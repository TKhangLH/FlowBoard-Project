import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Rate } from 'k6/metrics';
import ws from 'k6/ws';

const stagingApi = 'https://flowboard-api-staging.onrender.com';
const baseUrl = (__ENV.BASE_URL || stagingApi).replace(/\/+$/, '');
const origin = (__ENV.FRONTEND_ORIGIN || 'https://flowboard-staging.vercel.app').replace(/\/+$/, '');
const isLocal = /^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl);
const targetVus = Number(__ENV.TARGET_VUS || 10);
const preflight = targetVus === 1;
const maxErrorRate = Number(__ENV.MAX_ERROR_RATE ?? 0.01);

if (baseUrl !== stagingApi && !isLocal) {
  throw new Error('BASE_URL must be the FlowBoard Staging API or a local loopback server.');
}
if (![1, 10, 50, 100].includes(targetVus) || (isLocal && !preflight)) {
  throw new Error('TARGET_VUS must be 1, 10, 50 or 100. Use 1 for local verification.');
}
if (!Number.isFinite(maxErrorRate) || maxErrorRate <= 0 || maxErrorRate >= 1) {
  throw new Error('MAX_ERROR_RATE must be greater than 0 and less than 1.');
}
if (!__ENV.FIXTURES_FILE) {
  throw new Error('Set FIXTURES_FILE to a private JSON file containing synthetic Staging fixtures.');
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fixtures = new SharedArray('pbi033 fixtures', () => {
  let rows;
  try {
    rows = JSON.parse(open(__ENV.FIXTURES_FILE).replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Cannot read FIXTURES_FILE as JSON.');
  }
  if (!Array.isArray(rows) || rows.length < targetVus) {
    throw new Error('Provide at least one fixture row per target VU.');
  }

  const selected = rows.slice(0, targetVus);
  const emails = new Set();
  const cards = new Set();
  for (const [index, row] of selected.entries()) {
    const validText = typeof row?.email === 'string' && row.email.trim() === row.email &&
      row.email.includes('@') && typeof row.password === 'string' && row.password.length > 0;
    if (!validText || !['workspaceId', 'boardId', 'cardId', 'listAId', 'listBId'].every(
      (key) => typeof row[key] === 'string' && uuid.test(row[key])
    ) || row.listAId === row.listBId) {
      throw new Error('Invalid fixture at row ' + (index + 1) + '. Check the required fields and List IDs.');
    }

    const email = row.email.toLowerCase();
    if (emails.has(email) || cards.has(row.cardId)) {
      throw new Error('Each selected fixture must have a unique account and Card ID.');
    }
    emails.add(email);
    cards.add(row.cardId);
  }
  return selected;
});

const journeyFailed = new Rate('pbi033_journey_failed');
const connections = new Counter('pbi033_ws_connections');
http.setResponseCallback(http.expectedStatuses(200));

export const options = {
  scenarios: {
    pbi033: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: preflight ? '1s' : '1m', target: targetVus },
        { duration: preflight ? '10s' : '5m', target: targetVus },
        { duration: preflight ? '1s' : '15s', target: 0 },
      ],
      gracefulRampDown: '45s',
      gracefulStop: '45s',
    },
  },
  // Keep dynamic paths out of the output. Route names are supplied below.
  systemTags: ['status', 'method', 'name', 'group', 'check', 'scenario', 'expected_response', 'error_code'],
  thresholds: {
    http_req_failed: ['rate<' + maxErrorRate],
    pbi033_journey_failed: ['rate<' + maxErrorRate],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'max'],
};

let accessToken;
let loginRejected = false;

function request(step, method, path, body, validData) {
  const headers = { Origin: origin };
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const response = http.request(method, baseUrl + path, body === null ? null : JSON.stringify(body), {
    headers,
    tags: { name: step },
    redirects: 0,
    timeout: '8s',
  });
  let data;
  if (response.status === 200) {
    try {
      data = response.json('data');
    } catch {
      // A non-JSON response fails the same check as an invalid envelope.
    }
  }
  const passed = check(response, {
    [step]: () => response.status === 200 && validData(data),
  }, { step });
  return passed ? data : null;
}

function openBoard(fixture) {
  const { workspaceId, boardId, cardId, listAId, listBId } = fixture;
  const hasId = (rows, id) => Array.isArray(rows) && rows.some((row) => row?.id === id);

  if (!request('workspace_list', 'GET', '/api/workspaces', null,
    (data) => hasId(data?.memberWorkspaces, workspaceId))) return null;
  if (!request('workspace_open', 'GET', '/api/workspaces/' + workspaceId, null,
    (data) => data?.id === workspaceId)) return null;
  if (!request('board_list', 'GET', '/api/workspaces/' + workspaceId + '/boards', null,
    (data) => hasId(data, boardId))) return null;
  if (!request('board_open', 'GET', '/api/boards/' + boardId, null,
    (data) => data?.id === boardId)) return null;

  let offset = 0;
  let card;
  do {
    const page = request('board_cards', 'GET',
      '/api/boards/' + boardId + '/cards?archived=false&groupBy=list&includeDescription=true&limit=100&offset=' + offset,
      null, (data) => Array.isArray(data?.cards) &&
        hasId(data.lists, listAId) && hasId(data.lists, listBId) &&
        (data.nextOffset === null || (Number.isSafeInteger(data.nextOffset) && data.nextOffset > offset))
    );
    if (!page) return null;
    card = page.cards.find((entry) => entry?.id === cardId);
    offset = page.nextOffset;
  } while (!card && offset !== null);

  const inTestList = card?.listId === listAId || card?.listId === listBId;
  return check(card, { 'card is in one of the fixture Lists': () => inTestList }) ? card : null;
}

function runBoardSession(fixture, card, position) {
  let joined = false;
  let opened = false;
  let plannedClose = false;
  let moves = 0;
  let moveFailed = false;
  let socketFailed = false;
  let currentList = card.listId;
  let handshake;

  try {
    handshake = ws.connect(baseUrl.replace(/^http/, 'ws') + '/ws', {
      headers: { Origin: origin, Authorization: 'Bearer ' + accessToken },
      tags: { name: 'board_websocket' },
    }, (socket) => {
      function moveCard() {
        const targetListId = currentList === fixture.listAId ? fixture.listBId : fixture.listAId;
        const moved = request('card_move', 'PATCH', '/api/cards/' + card.id + '/move',
          { targetListId, position },
          (data) => data?.id === card.id && data.listId === targetListId);
        if (!moved) {
          moveFailed = true;
          socket.close();
          return;
        }
        currentList = moved.listId;
        moves += 1;
      }

      socket.on('open', () => {
        opened = true;
        connections.add(1, { event: 'open' });
        socket.send(JSON.stringify({ type: 'join_board', boardId: fixture.boardId }));
        socket.setTimeout(() => {
          if (!joined) socket.close();
        }, 5000);
      });
      socket.on('error', () => { socketFailed = true; });
      socket.on('message', (raw) => {
        let message;
        try {
          message = JSON.parse(raw);
        } catch {
          socketFailed = true;
          socket.close();
          return;
        }
        if (message?.type === 'error') {
          socketFailed = true;
          socket.close();
          return;
        }
        if (joined || message?.type !== 'joined_board' || message.boardId !== fixture.boardId) return;

        joined = true;
        socket.setTimeout(moveCard, preflight ? 300 : 1500 + Math.random() * 2500);
        socket.setInterval(moveCard, preflight ? 1000 : 6000 + Math.random() * 3000);
        socket.setTimeout(() => {
          plannedClose = true;
          socket.close();
        }, preflight ? 3000 : 22000 + Math.random() * 6000);
      });
    });
  } catch {
    socketFailed = true;
  } finally {
    if (opened) connections.add(1, { event: 'close' });
  }

  return check(handshake, {
    'WebSocket upgrades with HTTP 101': (response) => response?.status === 101,
    'WebSocket confirms joined_board': () => joined,
    'WebSocket stays open through the Board session': () => plannedClose && !socketFailed,
    'Board session moves its Card': () => moves > 0 && !moveFailed,
  });
}

export default function () {
  const index = exec.vu.idInTest - 1;
  const fixture = fixtures[index];
  let passed = false;
  try {
    if (!accessToken && !loginRejected) {
      const session = request('login', 'POST', '/api/auth/login',
        { email: fixture.email, password: fixture.password },
        (data) => typeof data?.accessToken === 'string' && data.accessToken.length > 0 &&
          data.user?.isEmailVerified === true);
      accessToken = session?.accessToken;
      // Avoid retrying a rejected login and locking the fixture account.
      loginRejected = !accessToken;
    }
    if (!accessToken) return;

    const card = openBoard(fixture);
    // The fixture Board reserves this fractional position for this VU in both Lists.
    const position = 'bzz' + index.toString(36).padStart(2, '0') + 'V';
    if (card) passed = runBoardSession(fixture, card, position);
  } finally {
    journeyFailed.add(!passed);
    sleep(passed ? 1 + Math.random() * 2 : 3);
  }
}

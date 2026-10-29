import { randomUUID } from 'node:crypto';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { expect } from 'vitest';
import { buildApp } from '../../src/app.js';
import { createTokens } from '../../src/tokens.js';
import { config, fixtureUser, MemoryRepository } from '../helpers.js';
import { MemoryBoardOperations } from './operations.fixture.js';

/** Official feature interpreter: production HTTP/auth/service, fixture storage. */
export class FeatureWorld {
  readonly store = new MemoryBoardOperations();
  readonly authRepo = new MemoryRepository();
  readonly users = new Map<string, string>();
  readonly tokens = new Map<string, string>();
  readonly settings = config();
  app!: FastifyInstance;
  boardId = '';
  status: number | undefined;
  response: { data?: Record<string, unknown> } = {};
  actor: string | undefined;
  before: ReturnType<MemoryBoardOperations['snapshot']> | undefined;
  async init() {
    this.app = await buildApp({ config: this.settings, repo: this.authRepo, boardOperationsRepo: this.store, boardListCardFixtures: true,
      passwords: { hash: async () => 'synthetic', verify: async () => false } });
    return this;
  }
  user(name: string) {
    let id = this.users.get(name);
    if (!id) {
      const user = fixtureUser(null); user.fullName = name;
      id = user.id; this.users.set(name, id); this.authRepo.users.set(id, user); this.store.users.add(id);
    }
    return id;
  }
  board(name: string) {
    const board = [...this.store.boards.values()].find(row => row.name === name);
    if (!board) throw new Error(`Fixture Board not found: ${name}`);
    return board;
  }
  list(name: string) {
    const list = [...this.store.lists.values()].find(row => row.name === name);
    if (!list) throw new Error(`Fixture List not found: ${name}`);
    return list;
  }
  card(name: string) {
    const card = [...this.store.cards.values()].find(row => row.name === name);
    if (!card) throw new Error(`Fixture Card not found: ${name}`);
    return card;
  }
  async login(name: string) {
    // Tokens are reused across role changes: privileges must come from live membership.
    if (!this.tokens.has(name)) {
      this.tokens.set(name, (await createTokens(this.settings, () => new Date()).issue(this.user(name))).accessToken);
    }
    this.actor = name;
  }
  async request(name: string, options: InjectOptions) {
    if (!this.tokens.has(name)) throw new Error(`Actor has not logged in: ${name}`);
    this.before = this.store.snapshot();
    const response = await this.app.inject({ ...options, headers: { authorization: `Bearer ${this.tokens.get(name)}` } });
    this.status = response.statusCode;
    this.response = response.json();
  }
  async action(name: string, action: string, suffix: string) {
    // Only role-verification And steps may act as another signed-in user.
    const base = `/api/boards/${this.boardId}`;
    let m: RegExpMatchArray | null;
    let request: InjectOptions;
    if ((m = action.match(/^thêm thành viên mới '([^']+)' với vai trò '(Admin|Member|Observer)'$/))) {
      const board = suffix.match(/^ vào "([^"]+)"$/); if (!board) throw new Error(`Unmapped action suffix: ${suffix}`);
      request = { method: 'POST', url: `/api/boards/${this.board(board[1]).id}/members`, payload: { userId: this.user(m[1]), role: m[2] } };
    } else if ((m = action.match(/^thêm thành viên mới '([^']+)' vào '([^']+)'$/)) && suffix === '') {
      request = { method: 'POST', url: `/api/boards/${this.board(m[2]).id}/members`, payload: { userId: this.user(m[1]) } };
    } else if ((m = action.match(/^xóa '([^']+)'$/))) {
      const board = suffix.match(/^ khỏi "([^"]+)"$/); if (!board) throw new Error(`Unmapped action suffix: ${suffix}`);
      request = { method: 'DELETE', url: `/api/boards/${this.board(board[1]).id}/members/${this.user(m[1])}` };
    } else if ((m = action.match(/^thay đổi vai trò của '([^']+)' thành '(Admin|Member|Observer)'$/)) && suffix === '') {
      request = { method: 'PATCH', url: `${base}/members/${this.user(m[1])}`, payload: { role: m[2] } };
    } else if ((m = action.match(/^tạo một List mới có tên '([^']+)'$/))) {
      const board = suffix.match(/^ trong "([^"]+)"$/); if (!board) throw new Error(`Unmapped action suffix: ${suffix}`);
      request = { method: 'POST', url: `/api/boards/${this.board(board[1]).id}/lists`, payload: { name: m[1] } };
    } else if ((m = action.match(/^tạo một Card mới có tên '([^']+)'$/))) {
      const list = suffix.match(/^ trong List '([^']+)'$/); if (!list) throw new Error(`Unmapped action suffix: ${suffix}`);
      request = { method: 'POST', url: `${base}/lists/${this.list(list[1]).id}/cards`, payload: { name: m[1] } };
    } else if ((m = action.match(/^cập nhật Card '([^']+)' với mô tả '([^']+)'$/)) && suffix === '') {
      request = { method: 'PATCH', url: `${base}/cards/${this.card(m[1]).id}`, payload: { description: m[2] } };
    } else if ((m = action.match(/^sửa tên List '([^']+)' thành '([^']+)'$/)) && suffix === '') {
      request = { method: 'PATCH', url: `${base}/lists/${this.list(m[1]).id}`, payload: { name: m[2] } };
    } else if ((m = action.match(/^xóa Card '([^']+)'$/)) && suffix === '') {
      request = { method: 'DELETE', url: `${base}/cards/${this.card(m[1]).id}` };
    } else if ((m = action.match(/^xóa List '([^']+)'$/)) && suffix === '') {
      request = { method: 'DELETE', url: `${base}/lists/${this.list(m[1]).id}` };
    } else if ((m = action.match(/^xóa Board '([^']+)'$/)) && suffix === '') {
      request = { method: 'DELETE', url: `/api/boards/${this.board(m[1]).id}` };
    } else if ((m = action.match(/^xem thông tin Board '([^']+)'$/)) && suffix === '') {
      request = { method: 'GET', url: `/api/boards/${this.board(m[1]).id}` };
    } else if ((m = action.match(/^cập nhật List có ID '([^']+)' với tên '([^']+)'$/)) && suffix === '') {
      request = { method: 'PATCH', url: `${base}/lists/${m[1]}`, payload: { name: m[2] } };
    } else if ((m = action.match(/^xóa Card có ID '([^']+)'$/)) && suffix === '') {
      request = { method: 'DELETE', url: `${base}/cards/${m[1]}` };
    } else if ((m = action.match(/^xóa Board có ID '([^']+)'$/)) && suffix === '') {
      request = { method: 'DELETE', url: `/api/boards/${m[1]}` };
    } else throw new Error(`Unmapped Gherkin action: ${action}${suffix}`);
    await this.request(name, request);
  }
  success() { expect(this.status).toBeDefined(); expect(this.status).toBeGreaterThanOrEqual(200); expect(this.status).toBeLessThan(300); }
  async step(text: string) {
    let m: RegExpMatchArray | null;
    if ((m = text.match(/^Một Board có tên "([^"]+)" tồn tại$/))) {
      this.boardId = randomUUID(); this.store.boards.set(this.boardId, { id: this.boardId, name: m[1] });
    } else if ((m = text.match(/^Người dùng "([^"]+)" với vai trò "(Admin|Member|Observer)" là thành viên của "([^"]+)"$/))) {
      const boardId = this.board(m[3]).id, userId = this.user(m[1]);
      this.store.members.set(this.store.memberKey(boardId, userId), { boardId, userId, role: m[2] });
    } else if ((m = text.match(/^Người dùng "([^"]+)" không phải là thành viên của "([^"]+)"$/))) {
      expect(this.store.members.has(this.store.memberKey(this.board(m[2]).id, this.user(m[1])))).toBe(false);
    } else if ((m = text.match(/^Một List có tên "([^"]+)" tồn tại trong "([^"]+)"$/))) {
      const id = randomUUID(); this.store.lists.set(id, { id, boardId: this.board(m[2]).id, name: m[1] });
    } else if ((m = text.match(/^Một Card có tên "([^"]+)" tồn tại trong List "([^"]+)"$/))) {
      const id = randomUUID(); this.store.cards.set(id, { id, listId: this.list(m[2]).id, name: m[1], description: null });
    } else if ((m = text.match(/^"([^"]+)" đang đăng nhập$/))) {
      await this.login(m[1]);
    } else if ((m = text.match(/^"([^"]+)" thực hiện hành động "([^"]+)"(.*)$/))) {
      expect(this.actor).toBe(m[1]); await this.action(m[1], m[2], m[3]);
    } else if ((m = text.match(/^"([^"]+)" (không thể|có thể) thực hiện hành động "([^"]+)"(.*)$/))) {
      const previousActor = this.actor;
      await this.login(m[1]); await this.action(m[1], m[3], m[4]);
      if (m[2] === 'không thể') { expect(this.status).toBe(403); expect(this.store.snapshot()).toEqual(this.before); }
      else this.success();
      this.actor = previousActor;
    } else if ((m = text.match(/^"([^"]+)" được thêm thành công vào "([^"]+)" với vai trò "([^"]+)"$/))) {
      this.success(); const member = await this.store.roles.findRole({ boardId: this.board(m[2]).id, userId: this.user(m[1]) });
      expect(member?.role).toBe(m[3]); expect(this.response.data).toMatchObject({ userId: this.user(m[1]), role: m[3] });
    } else if ((m = text.match(/^"([^"]+)" không còn là thành viên của "([^"]+)"$/))) {
      this.success(); expect(await this.store.roles.findRole({ boardId: this.board(m[2]).id, userId: this.user(m[1]) })).toBeNull();
    } else if ((m = text.match(/^"([^"]+)" bị xóa thành công$/))) {
      this.success(); expect([...this.store.boards.values()].some(row => row.name === m![1])).toBe(false);
    } else if ((m = text.match(/^Một List có tên "([^"]+)" được tạo thành công$/))) {
      this.success(); expect(this.list(m[1]).boardId).toBe(this.boardId); expect(this.response.data).toMatchObject({ name: m[1] });
    } else if ((m = text.match(/^Một Card có tên "([^"]+)" được tạo thành công trong List "([^"]+)"$/))) {
      this.success(); expect(this.card(m[1]).listId).toBe(this.list(m[2]).id); expect(this.response.data).toMatchObject({ name: m[1] });
    } else if ((m = text.match(/^Card "([^"]+)" có mô tả '([^']+)'$/))) {
      this.success(); expect(this.card(m[1]).description).toBe(m[2]); expect(this.response.data).toMatchObject({ description: m[2] });
    } else if ((m = text.match(/^(Card|List) "([^"]+)" bị xóa thành công$/))) {
      this.success(); const rows = m[1] === 'Card' ? this.store.cards : this.store.lists;
      expect([...rows.values()].some(row => row.name === m![2])).toBe(false);
    } else if ((m = text.match(/^Thông tin Board "([^"]+)" được hiển thị thành công$/))) {
      this.success(); expect(this.response.data).toMatchObject(this.board(m[1]));
    } else if ((m = text.match(/^Vai trò của "([^"]+)" là "([^"]+)"$/))) {
      this.success(); expect((await this.store.roles.findRole({ boardId: this.boardId, userId: this.user(m[1]) }))?.role).toBe(m[2]);
    } else if ((m = text.match(/^API trả về lỗi (403 Forbidden|404 Not Found)( \(hoặc lỗi phù hợp khác nếu hệ thống không cho phép admin tự (xóa\/hạ cấp|hạ cấp)\))?$/))) {
      expect(this.status).toBe(Number(m[1].slice(0, 3))); expect(this.store.snapshot()).toEqual(this.before);
    } else throw new Error(`Unmapped Gherkin step: ${text}`);
  }
}

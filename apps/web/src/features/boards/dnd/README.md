# PBI-012 — Card drag/drop on the main application

The normal `/` application (localhost:5173 in development) enables Card drag/drop
for the current Board's Admin/Member roles. No query parameter or special preview
page is required. Observer, missing and invalid roles are blocked by both the UI
and the controller action. Roles come from the existing Board loading flow;
local movement is not evidence of backend authorization.

Without an API adapter, the singleton `boardMoveController` changes membership
and order only in the FE store. Card identity and other Card fields are preserved.
After a valid change the Board shows **“Vị trí thẻ chưa lưu lên máy chủ.”**
Cancellation, invalid drops and unchanged order do not write state or create a new
unsaved status. Navigating away and back preserves the status for that actor.
There is no move/load request, invented endpoint, fractional-key generation or
server-success notification. Existing mock mode and store persistence are unchanged;
API mode does not fall back to mock. Cache persistence after F5 is not backend
persistence. Auth, Board metadata and create/rename still use the existing API.

`createMoveController(port, adapter?)` is independently injectable. Without an
adapter it applies local moves and rechecks the current role/session on every
action. With an adapter it retains the pending/reconciliation path. `loadBoard`
must return the requested Board, ordered Lists/Cards and the current actor's role.
`move` receives an internal neighbor-based intent, not an agreed network payload:
neighbors are computed after removing the active Card; null denotes a boundary.
The adapter path waits for load before enabling writes, rechecks role/session,
permits one pending move per Board across unmount/remount, and reconciles before
unlocking. Unknown network outcomes never automatically retry the write.
Definitive 4xx failures undo the move where safe; 401/403 block further gestures.
Other failures refetch; failed reconciliation requires explicit retry. Generation,
actor identity and Board existence checks discard obsolete responses. Aborting
does not establish that the backend rolled back.

The eventual HTTP adapter must reuse `src/api.ts` and the existing auth callbacks
(shared refresh, final unauthorized handling). It must define error statuses and
ordering/version semantics with BE before being injected at `storePort.ts`.
Do not replay unsaved local changes automatically. API read/move,
conflict/idempotency and real F5 verification remain blocked by BE. No API or DB
test is run by this FE suite.

## Coordination with PBI-023

Title editing remains in KanbanCard/KanbanColumn. The whole Card title/background
is the drag surface; the handle/icon and its CSS were removed. Mouse activation
requires 8px movement. Touch uses a 250ms hold with 8px tolerance: moving before
activation cancels the pending drag and permits ordinary native scrolling.
The Card keeps native touch-action (auto), not touch-action:none.

The Card remains a listitem and is focusable only when dragging is permitted.
Space/Enter starts/drops, arrows choose position/List, Escape cancels; focus follows
the Card after movement. No extra handle is needed for keyboard use.

`cardActivation.ts` excludes button, input, textarea, select, link, contenteditable,
interactive ARIA roles, `data-no-drag` and `data-drag-interactive` descendants.
Keyboard activation only originates from the focused Card root. New inline-edit
or custom controls can opt out without implementing sensor logic.
`SortableKanbanCard.isEditing` disables all activation for that Card;
`DroppableCardList.isCardEditing(cardId)` forwards state owned by PBI-023.
KanbanCard/SortableKanbanCard accept children for editor/action composition.
Pass editing state when inline edit lands. Inputs/contenteditable receiving focus
also permanently cancel an active gesture. After dragging, Card click/double-click
capture suppresses trailing mouse/touch clicks (including across a List remount)
for up to 700ms; a fresh pointer/key gesture clears that guard so normal subsequent
interaction works. Add-card/List controls remain outside the drag surface.
Reconciliation merges ordering while retaining
titles and new Cards changed during the request. Full inline-edit behavior still
requires integration regression once PBI-023 is available.

## Verification

- `pnpm.cmd --filter web test`: Vitest Node tests, plus jsdom component tests via
  a per-file directive. DOM tests do not prove browser geometry.
- `pnpm.cmd --filter web test:browser`: Playwright uses installed Google Chrome
  (`channel: chrome`) and the real `/` entry, navigating Workspace → Board without
  `?data=mock`. It starts only the frontend, uses `envDir: false` and no real
  credentials/environment files. Traces go under ignored node_modules cache.
- `pnpm.cmd --filter web typecheck`, `lint`, `build`.

Browser coverage includes pointer ordering/transfers/empty Lists/boundaries,
placeholder position, Escape/outside drop, keyboard movement/focus, touch long
press/native swipes, title/background mouse starts, sub-threshold clicks, trailing
click suppression, control exclusions, add-card/focus, List rename and permissions
overriding cached Admin. Browser tests insert synthetic Card controls/detail/edit
listeners to check future interaction boundaries without implementing PBI-023.
It does not test a real API, backend permission enforcement, server conflicts or
persistence after F5.

`e2e/main-app.ts` seeds synthetic auth state without a token and synthetic cached
List/Card data. It simulates the existing metadata/create/rename API responses.
Children must be seeded because the existing backend metadata read does not load
them. Unknown API requests are aborted and fail the test. No move endpoint is
mocked; tests assert there is no move request, and no Card is lost or duplicated.
These are real browser FE interactions with simulated data, not API/DB tests.

## File and dependency audit

Removed DnD-only `mockAdapter.ts`: the controller's local path needs no adapter.
Removed `e2e/fixture.html` and `fixture.tsx`: tests now use the normal app entry.
Removed their imports and the special test-mode config. Existing project mock mode
is untouched. Kept model/controller/storePort, DnD components and tests, the adapter
abstraction, Playwright config/script and this handoff for current verification
and future BE integration.

All added dependencies remain used: dnd-kit core/sortable/utilities for DnD,
Testing Library React/DOM and jsdom for component tests, Playwright for main-app
browser tests. No dependency or file belonging to another PBI was removed.

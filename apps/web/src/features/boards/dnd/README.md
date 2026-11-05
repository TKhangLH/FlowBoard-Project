# PBI-012 — Card drag/drop on the main application

The normal `/` application (localhost:5173 in development) enables Card drag/drop
for the current Board's Admin/Member roles. No query parameter or special preview
page is required. Observer, missing and invalid roles are blocked by both the UI
and the controller action. Roles come from the existing Board loading flow;
local movement is not evidence of backend authorization.

In API mode, `boardMoveController` uses `cardMoveWriter` and the shared API client
to send `PATCH /api/cards/:id/move` with `{ targetListId, prevKey, nextKey }`.
Neighbor keys come from server-issued Card `position` values; null denotes an
edge. The server allocates the moved Card's new key. FE retains that key from the
validated CardDto response, preserving titles, labels, deadlines and other fields.
There is no FE-generated activity: reopening Card details reads the server's
`GET /api/cards/:id/activities` response.

One pending write locks movement per Board. HTTP, network and invalid-response
failures undo the optimistic ordering where it still belongs to that operation,
preserve concurrent edits, and display an error. Writes are never retried
automatically except the shared client's token refresh/retry. A network failure
or abort can happen after server commit; a local rollback does not prove server
rollback. No full Board/List/Card read endpoint exists in the current contract,
so this integration does not invent a refetch endpoint or claim F5 verification.

Legacy cached neighbors without `position` fail with an explicit error instead of
inventing fractional keys. Newly created API Cards retain `position`. API mode
never falls back to local moves. In mock mode only, movement stays local and
shows **“Vị trí thẻ chưa lưu lên máy chủ.”**; it does not generate fake activity.

The earlier API Card creation mapping discarded `position`, so persisted Cards
from that version can still lack it. Do not clear that cache or infer keys from
array indexes. A moved Card does not need its old key to enter an empty List:
both boundaries are null and only the server supplies its new key. Inserting next
to a legacy neighbor remains blocked until an authoritative Card/List read is
available (neither exists in the current production routes). Invalid Base62 keys
and reversed/equal boundaries also fail without a write or cache replacement.
An explicit successful rename can recover that Card's missing/invalid key from
its CardDto, provided its List still matches; no rename is issued just to read a key.

There is a separate BE allocator limit: `allocateBetween(null, 'a0')` throws
because it cannot prepend before its minimum key and no rebalance route exists.
FE sends the actual boundaries and rolls back the rejected move, displaying
`ORDER_UNAVAILABLE`'s message. This requires a BE change to enable that drop;
changing fixtures or generating a position in FE is not a production fix.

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

The third argument `createMoveController(port, undefined, writer)` connects the
production write-only contract without requiring the optional full-snapshot
adapter. Do not replay old unsaved moves automatically. `moveApi.test.tsx` covers
PATCH payloads, response identity validation, rollback, pending locks, permission
guards, refresh and activity reads with simulated HTTP. The browser test
`e2e/move-activity-api.spec.ts` exercises mouse drag, PATCH success/failure,
reopening the Modal and rendering `CARD_MOVED` from a simulated GET. Run it with
`pnpm --filter web exec playwright test e2e/move-activity-api.spec.ts`.
These tests do not exercise a real API/database or prove server audit persistence.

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
List/Card data with UUIDs and server-style ordering keys. It simulates the existing
metadata/create/rename/move API responses. Only the test server fixture imports
the BE schema and key allocator to keep simulated PATCH responses consistent.
Children must be seeded because the existing backend metadata read does not load
them. Unknown API requests are aborted and fail the test. Tests assert the expected
move requests, no writes for canceled/forbidden gestures, and no lost/duplicate Cards.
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

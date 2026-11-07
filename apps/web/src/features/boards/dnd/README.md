# PBI-013: Fractional indexing on the main application

Admin/Member can move Cards; Observer and unknown roles remain blocked. The FE
uses the vendored CC0 fractional-indexing v3.2.0 implementation (see vendor/README.md).
At Drop, neighbors are selected after removing the moved Card, and
positionForMove generates a string for the beginning, middle, end or empty List.
Only the moved Card receives a new key; no list-wide updates or rebalancing writes
are sent. Long keys remain strings and are neither truncated nor coerced to numbers.

In API mode the controller immediately projects both order and position, then sends
one PATCH /api/cards/:id/move with { targetListId, position }. targetListId is
required by the current contract even for same-List moves. Zod validates the
nonempty canonical key and UUID before transport. A validated CardDto updates only
the ordering key, preserving edits, labels, deadlines and other local Card fields.
One pending move per Board prevents overlapping writes. Failures restore the old
position and order where still safe, preserve concurrent edits, and show an alert
toast. Only the shared authentication client may retry after refreshing a token.
Network failure/abort does not prove the server rolled back its transaction.

API metadata mapping, injected snapshot reads and persisted API-cache hydration
sort Cards by their position. comparePositions maps Base62 symbols to an
order-preserving decimal alphabet before localeCompare: default localeCompare
on raw keys would incorrectly reverse aZ and aa. Unknown legacy keys preserve
their slots and are never inferred from array indexes. Missing/invalid neighbor
keys block a move with an error. Local mock-mode movement retains its existing
unsaved behavior; it does not claim server persistence or generate audit activity.

## Integration limits requiring Backend work

- The current BE allocator accepts only lowercase-headed positive keys. Standard
  fractional-indexing produces Zz before a0. That request is rejected by the BE;
  the FE rolls back and displays its error. Supporting this boundary requires
  accepting standard negative keys or providing a transactional rebalance contract.
  FE cannot fix it while updating only one Card and preserving existing keys.
- No production GET for Lists/Cards/full Board exists in docs/api-contract.md.
  F5 tests prove persisted FE-cache restoration, not database reload or cross-device
  persistence. No undocumented endpoint is called.
- The BE accepts some noncanonical keys such as a00, which the standard generator
  cannot use as a neighbor. They remain visible and sortable; a move using them
  fails safely pending authoritative repair. No client-wide rewrite is attempted.

## Controller and existing drag interactions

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
database persistence after F5. The PBI-013 browser case verifies F5 from the FE cache.

`e2e/main-app.ts` seeds synthetic auth state without a token and synthetic cached
List/Card data with UUIDs and server-style ordering keys. It simulates the existing
metadata/create/rename/move API responses. Only the test server fixture imports
the BE schema and allocator validator to verify the supplied position before echoing it.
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

# PBI-010 / Issue #39 — List backend contract, phase 1

Status: implementation ports and fixture tests only. No HTTP routes are registered,
no DB adapter or migration exists, and no Board/Card tables are introduced.
This does not complete Issue #39 or its UI acceptance criteria.

## Sources and provisional decisions

Sources: `docs/features/board_list_card.feature`, Issue #39 supplied screenshot,
AGENTS.md, and the Agentic Scrum FlowBoard process document (service authorization,
Zod, reviewed API/schema decisions, permission matrix tests). The current user
authorization limits this phase to contracts, validation, service and fixtures.
Process examples do not authorize Git writes, deployment or database operations.

The following defaults await team review; they are NOT PO-approved:

| Decision | Phase-1 default |
| --- | --- |
| Title | Trim leading/trailing whitespace; required; maximum 255 |
| Length measurement | JavaScript/Zod string length (UTF-16 code units); reconcile with eventual DB constraint |
| Duplicates | Compare trimmed titles case-sensitively within a Board; applies to create and rename |
| List count | Maximum 50 per Board |
| List order | Nonnegative integer, first is 0, append after current maximum; retain gaps |

No case folding, Unicode normalization or internal-whitespace collapsing is added.
Renaming to the same trimmed title succeeds. Another Board may reuse the title.
Fractional indexing for Card remains the process document's direction; this phase
does not implement Card order, List reorder or Card movement.

## Proposed HTTP contract (not mounted)

All operations require a valid authenticated actor supplied by the auth adapter.
Never accept actor identity or role from the request body. UUID params and strict
JSON objects are validated with the schemas in `src/schemas/list.schema.ts`.
The route adapter must combine validated params/body, not merge unvalidated body
fields over route IDs. The service independently validates its input for direct callers.

| Method / path | JSON body | Proposed success |
| --- | --- | --- |
| POST `/api/boards/:boardId/lists` | `{ "title": "Todo" }` | 201 `{ "data": ListDto }` |
| PATCH `/api/boards/:boardId/lists/:listId` | `{ "title": "Backlog" }` | 200 `{ "data": ListDto }` |
| DELETE `/api/boards/:boardId/lists/:listId` | Optional `{ "confirmDeleteCards": false }` | 204, empty body, only for an empty List in phase 1 |

Omitted DELETE body is normalized by the future route to `{}`. Strings such as
`"false"` or `"true"` are invalid booleans. Unknown fields are rejected.
`ListDto` contains UUID `id`, UUID `boardId`, `title`, integer `position`, and ISO
`createdAt`/`updatedAt`. Service records use `Date`; the future route serializes them.
Board reads must return Lists ordered by position. The Board owner must settle
the read contract; no separate List GET endpoint is implemented here.

Proposed error body: `{ "code": "...", "message": "...", "details"?: { "cardCount": 2 } }`.

| Status | Code / meaning |
| --- | --- |
| 400 | `VALIDATION_ERROR` — invalid params, title, boolean or extra fields |
| 401 | `UNAUTHENTICATED` — service actor missing/invalid; HTTP auth also verifies token/user |
| 403 / 404 | Board authorization adapter denies access or hides inaccessible Board per PBI-009 policy |
| 404 | `BOARD_NOT_FOUND`, `LIST_NOT_FOUND` (including List belonging to another Board) |
| 409 | `LIST_TITLE_EXISTS`, `LIST_LIMIT_REACHED`, `LIST_POSITION_EXHAUSTED` |
| 409 | `LIST_NOT_EMPTY` — no destructive operation performed |
| 501 | `LIST_CARD_DELETION_NOT_IMPLEMENTED` — confirmed nonempty deletion is not implemented in phase 1 |

These mappings are proposed, not registered HTTP behavior. Authorization exceptions
propagate unchanged; agree their typed error mapping with Thuật before route wiring.
Unexpected infrastructure errors must use the existing sanitized server error policy,
never raw SQL or internal exception messages.

## Board authorization and transaction ports

`BoardAuthorization.assertPermission(tx, { actorId, boardId, action })` is mandatory;
there is no default allow implementation. Actions match PBI-009:
`list.create`, `list.update`, `list.delete`. The service calls it inside the
repository transaction before accessing List data or performing writes.
Workspace membership is not a substitute for Board authorization.

Coordinate with Thuật:

- Bind this port to PBI-009's canonical permission types and implementation.
- Confirm the role × action matrix, including whether Member may delete all Cards.
  Fixtures exercise allowed/denied actions, not an invented production role policy.
- Agree missing/inaccessible Board error semantics and how the adapter accesses
  authoritative permissions using the same transaction context.
- Define locking/revalidation when membership or permissions are revoked concurrently.

`ListRepository.transaction` must provide one transaction with rollback on failure.
`lockBoard` must serialize List mutations until transaction completion. Creation
checks uniqueness, count and maximum position under this lock; rename and deletion
also use it. Every List operation scopes by BOTH Board ID and List ID. The service
defensively rejects an incorrectly scoped returned record.

The future adapter must enforce uniqueness/validity in DB constraints as well,
translate constraint conflicts to domain errors, and coordinate lock order with
Board/Card writers. The port is a contract, not evidence that these guarantees exist.

## Safe deletion and confirmation

- Empty List: require Board permission, then `deleteEmptyList(boardId, listId)`.
- Nonempty List without confirmation: 409 `LIST_NOT_EMPTY`, including Card count;
  no write method is called. The UI can show the feature's confirmation warning.
- Proposed confirmation request: repeat DELETE with `confirmDeleteCards: true`.
  In phase 1, a nonempty List still fails with 501
  `LIST_CARD_DELETION_NOT_IMPLEMENTED`, and no write method is called.
- An empty List may be deleted with either boolean value when authorized.
- If the atomic empty-delete operation reports `not-empty` after the initial count,
  return 409 even when the caller sent confirmation. Never escalate to Card deletion.

No confirmation token, TTL, signature or Card deletion operation is implemented.
A boolean records explicit intent but does not bind it to the Card set seen in the
warning. Cards may be added/removed between warning and confirmation; count alone
does not identify that set. Before enabling nonempty deletion, the team must decide
whether confirmation covers the current set or requires re-confirmation on changes.
Do not claim the boolean solves this race.

Coordinate schema/FK, dependent Card records, writer locks, and atomic rollback with
the Card owner. `deleteEmptyList` must refuse if any Card exists at deletion time,
never cascade. A preliminary count is insufficient. Real nonempty deletion must
delete only the target List's Cards and the List in one transaction, with reviewed
concurrent-insert behavior. None of this is implemented against PostgreSQL here.

## Validation and outstanding dependencies

`tests/list.test.ts` uses synthetic IDs and an in-memory fixture. It covers strict
validation, direct service callers, title trimming/duplicates, limits, order/gaps,
permission action names and denial, wrong-Board Lists, and no writes on rejection.
The adapter's late nonempty refusal is stubbed to test service error handling.
Failure-path coverage includes missing actors on update/delete, authorization
errors for all actions, each repository read/lock step, write rejection, and
transaction rejection both before and after its callback completes. Assertions
check original error propagation and that subsequent operations are not called;
the service must not report success when the transaction promise rejects.
These are control-flow tests only. The fixture does not undo mutations after a
callback or simulate a commit. Rollback, commit and concurrency must be tested
against real PostgreSQL once the database adapter exists.
Fixtures do NOT prove SQL constraints, real deletion, rollback, locking, isolation,
concurrent writes or authorization-revocation behavior.

Backend checks: targeted Vitest List suite, existing non-DB suite, lint, typecheck,
and TypeScript build. Do not run entrypoints or import environment-loading DB modules
at runtime. Tests use Vitest's existing `envDir: false` configuration.

Blocked before production: Board schema/PBI-008; Thuật's PBI-009 authorization
adapter and role matrix; Card schema/FKs and deletion concurrency; team review of
defaults; reviewed additive migration path (the current reconciliation runner is
not a future migration framework); real PostgreSQL adapter and integration tests;
HTTP wiring with real dependencies. No fake dependency may be registered in production.

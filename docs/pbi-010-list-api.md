# PBI-010 / Issue #39 — List backend contract, phase 1

Current status: the List service, PostgreSQL repository, and HTTP plugin exist.
`apps/api/index.ts` supplies the List service to `buildApp`, so these routes are
registered by the production entrypoint. `buildApp` alone only registers the
routes for dependencies supplied by its caller. The Drizzle source declares
List/Card tables, but the migration journal has no reviewed child-table
migration; route registration therefore does not prove database deployment.
See the canonical [API Contract](./api-contract.md) for current request/response
shapes and deployment gates.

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
Card ordering and movement are implemented separately; see the canonical API
Contract for their current wire shape. This phase does not implement List reorder.

## HTTP routes (production entrypoint wiring)

`src/routes/list.routes.ts` exports an encapsulated `listRoutes` Fastify plugin
requiring `{ service }` with the existing List service methods. It requires the
existing `authenticate` decorator at registration and invokes it on every request.
Only `request.userId` supplies the actor. It adds no permission policy; the real
List service still authorizes every action, including direct calls. Tests use
synthetic repositories/authorization, while `apps/api/index.ts` wires the
PostgreSQL List repository/service into the production entrypoint. The HTTP
contract below is current; production database readiness remains gated on a
reviewed, registered migration.

All operations require a valid authenticated actor supplied by the auth adapter.
Never accept actor identity or role from the request body. UUID params and strict
JSON objects are validated with the schemas in `src/services/list.schema.ts`.
The route adapter must combine validated params/body, not merge unvalidated body
fields over route IDs. The service independently validates its input for direct callers.

| Method / path | JSON body | Success |
| --- | --- | --- |
| POST `/api/boards/:boardId/lists` | `{ "title": "Todo" }` | 201 `{ "data": ListDto }` |
| PATCH `/api/boards/:boardId/lists/:listId` | `{ "title": "Backlog" }` | 200 `{ "data": ListDto }` |
| DELETE `/api/boards/:boardId/lists/:listId` | Optional `{ "confirmDeleteCards": false }` | 204, empty body, only for an empty List in phase 1 |

Omitted DELETE body is normalized by the plugin to `{}`. Strings such as
`"false"` or `"true"` are invalid booleans. Unknown fields are rejected.
`ListDto` contains UUID `id`, UUID `boardId`, `title`, integer `position`, and ISO
`createdAt`/`updatedAt`. Service records use `Date`; the plugin serializes them.
There is no separate List GET endpoint. `GET /api/boards/:boardId` currently
returns Board metadata only, not Lists; see the canonical API Contract.

List domain error body: `{ "code": "...", "message": "...", "details"?: { "cardCount": 2 } }`.

| Status | Code / meaning |
| --- | --- |
| 400 | `VALIDATION_ERROR` — invalid params, title, boolean or extra fields |
| 401 | `UNAUTHENTICATED` — service actor missing/invalid; HTTP auth also verifies token/user |
| 403 / 404 | Board authorization adapter denies access or hides inaccessible Board per PBI-009 policy |
| 404 | `BOARD_NOT_FOUND`, `LIST_NOT_FOUND` (including List belonging to another Board) |
| 409 | `LIST_TITLE_EXISTS`, `LIST_LIMIT_REACHED`, `LIST_POSITION_EXHAUSTED` |
| 409 | `LIST_NOT_EMPTY` — no destructive operation performed |
| 501 | `LIST_CARD_DELETION_NOT_IMPLEMENTED` — confirmed nonempty deletion is not implemented in phase 1 |

These mappings are implemented inside the List plugin. Its error handler is
encapsulated and leaves the parent auth/diagnostics handler unchanged. Known
`ListError` codes map to fixed public messages/statuses, not exception messages.
Only a safe nonnegative integer Card count is exposed for `LIST_NOT_EMPTY`.
Unknown errors return generic 503 `SERVICE_UNAVAILABLE`, without exception details.
StatusCode/status 401 and 403 are mapped to generic
`UNAUTHENTICATED`/`FORBIDDEN` responses; this boundary does not grant permissions.
Guard reader 503 remains a generic 503. Confirm the typed mapping with Thuật later.

Authentication rejection sent directly by existing `authenticate` retains its
existing `{ message }` response (401); the plugin does not rewrite auth behavior.
Parser failures (400), oversized bodies (413) and unsupported media types (415)
use `INVALID_REQUEST` without echoing request content. Strict Zod rejection uses
`VALIDATION_ERROR`. Query parameters are rejected, including confirmation flags:
confirmation belongs only in the JSON body. Null DELETE body is invalid; only
an omitted body defaults to `{}`. These conservative choices avoid silently
ignoring misplaced destructive flags. Responses carry `Cache-Control: no-store`.
DTO serialization explicitly selects public fields and converts dates to ISO.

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
`tests/list.routes.test.ts` registers the plugin against existing authentication
and real synthetic JWT verification, with the real List service and fixture
repository/authorization. It covers HTTP statuses, actor provenance, strict
validation, scoped resources, permission denial, sanitized errors and plugin
encapsulation. Tokens are issued in the test; this suite does not exercise login
password verification or PBI-009's real guard. Existing auth tests cover login.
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

Remaining production gates: reconcile the deployed database baseline; review and
register migrations matching the current List/Card schema; execute the approved
migration process in an isolated database; and verify locking, constraints,
rollback and concurrent writes against PostgreSQL. The production entrypoint
already wires the route dependencies, but no database migration was run as part
of this contract alignment.

## Historical dependency survey: PBI-009 at 8acd0e0 (2026-10-29)

This survey records the integration baseline at that time. The current service
uses the canonical authorization implementation and production entrypoint
wiring; the API Contract is authoritative for current status.

Reference: `origin/feature/PBI-009-phan-quyen-be` at
`8acd0e00b38387483825b2fe7e8306403e25f3f6`, inspected with Git show/diff on
2026-10-29. No code was copied or merged into 010. Approval status is user-provided.

- Canonical contracts live in `src/authorization/contracts.ts`: `AuthenticatedActor`,
  `BoardAuthorization.assertAllowed/runAuthorized`, `BoardTarget`, `BoardAction`.
  Reuse them after the dependency is approved and available; replace 010's temporary
  authorization port, not the policy implementation. Action names already match.
- `list.create` needs a Board target. `list.update/delete` need a List target with
  `listId` and `expectedBoardId`. Current 010 `assertPermission` supplies no List
  target, so a method rename alone is insufficient. The service must still check
  authorization; middleware does not cache a grant that bypasses it.
- 009 currently permits Admin/Member List writes and denies Observer. Its guard
  returns 403 for missing/wrong-Board resources, unlike 010's post-authorization
  `LIST_NOT_FOUND` 404. Preserve failures; settle the API distinction with lead
  before integration. Do not infer Board permissions from Workspace roles.
- `createDbBoardReaders` queries membership by user and Board, List by ID and Card
  by ID. Bind readers and List writes to the SAME transaction client. Neither the
  guard nor `runAuthorized` owns a transaction or holds permission locks. Coordinate
  lock order/revalidation for membership revocation and resource changes with Thuật.
- Drizzle in 009 defines only minimal Board and membership additions. Its separate
  `db/migrations/001_create_board_membership.sql` also contains temporary List/Card
  tables. SQL Board has required `created_by`; Drizzle has `description` and a UUID
  default instead. Neither defines Board's Workspace relationship; membership user
  FK is absent. SQL List lacks updatedAt/uniqueness constraints; Card order is integer.
  These drafts are not the agreed Board/List/Card schema.
- SQL `cards.list_id` cascades on List deletion. Agree safe empty-delete behavior
  and Card insert races before using it; do not treat a prior count as protection.
  This SQL (UTF-16LE) is outside the current reconciliation runner/journal path.
  A reviewed additive migration/version is required; 010 does not alter the runner.
- 009's `memberApi.ts` defines unmounted examples with `{ ok: true }` callbacks,
  not implemented membership/Board/Card CRUD. Some prose in `board-permissions.md`
  still describes the older pre-auth baseline; source at the pinned commit wins.
- 009 contains both Vitest `.ts` and `.mts` configs with different include patterns.
  Verify test discovery explicitly on integration so auth/List/Gherkin are all run.
  Current 010 checks use `--config vitest.config.ts`; do not claim old documented
  fixture counts prove the combined branch or PostgreSQL behavior.

Confirmed deletion returning 501 is an unfinished capability, NOT fulfillment of
the Gherkin acceptance criterion that confirmation deletes the List and its Cards.
No confirmation token/TTL/signing, Card movement or new authorization policy is added.

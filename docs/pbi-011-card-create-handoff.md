# PBI-011 / Issue #27 — Card creation, phase 1 handoff

Baseline: main d75f68ac85c53461f4184fd5ae46969c7e58440c. Scope approved by user:
contracts, Zod, service, unit tests and this handoff. No production schema,
migration, DB adapter, HTTP registration, or update/delete/move is implemented.
No Git writes or database connections are part of this work.

## Baseline evidence

- `src/db/schema.ts` has Board 008 and canonical Board membership, no List/Card.
- 010's `src/repositories/list.repository.ts` is ports only. Its List service and
  injectable HTTP plugin have no production DB adapter or registration.
- 009's `tests/authorization/list-card.schema.fixture.ts`, historical
  `db/migrations/001_create_board_membership.sql`, and
  `drizzle/reconcile/board-children.sql` are not approved production List/Card
  foundations. The latter artifact is unregistered; root journal has no approved
  Board/List/Card migration. Do not run/copy these artifacts to fill dependencies.
- 009's sample createCard operation accepts name, defaults integer position, and
  lacks 011 limits/order. Its List/Card routes require an explicit test-only flag.
- FE `BoardCardItem` is `{ id, title }`, nested in List.cards. Proposed DTO adds
  ownership/order/timestamps and keeps title, rather than 009's fixture name.
- Read `AGENTS.md`, `board_list_card.feature`, `phan_quyen.feature`, 010 API notes,
  migration reconciliation and 009 PostgreSQL verification notes. The original
  Agentic Scrum process document was unavailable in the repo/connected sessions;
  010 notes confirm fractional indexing as a direction, not an algorithm contract.

## Interfaces for Thuật

`src/cards/card.contracts.ts` exports:

- `CardCreateRepository<Key>.transaction<T>(work): Promise<T>`
- `CardCreateTransaction<Key>`: canonical `roles` and `resources` readers,
  `lockBoard(boardId)`, `getCardStats(boardId, listId)`,
  `insertCard({ boardId, listId, title, position })`.
- `CardKeyAllocator<Key>`: `isValid(value)`, `compare(left, right)`,
  `allocateAfter(lastKey: Key | null): Promise<Key>`.
- `CardRecord<Key>`: id, listId, title, position, Date createdAt/updatedAt.
- `CardDto<Key>`: same public fields, with ISO string dates.

`createCardService<Key>(repository, allocator).create(actor, input)` returns
`Promise<CardRecord<Key>>`. The actor is canonical `AuthenticatedActor | null |
undefined`, supplied exclusively by trusted backend auth. The service validates
it, normalizes UUID case, and never derives identity from input. Type structure
alone cannot establish actor provenance; the eventual HTTP adapter must enforce it.
No default repository, allocator or permissive authorization is supplied.

`src/cards/card.schema.ts` exports strict `cardCreateParamsSchema`,
`cardCreateBodySchema`, `cardCreateInputSchema`, `cardTitleSchema`,
`CreateCardInput`, `CARD_TITLE_MAX_LENGTH`, `CARD_MAX_LIMIT`.

Proposed HTTP contract, **not mounted/implemented here**:

```
POST /api/boards/:boardId/lists/:listId/cards
Authorization: existing access-token authentication
Body: { "title": "Thiết kế giao diện Đăng nhập" }
201: { "data": CardDto<Key> }
```

Future adapter must use existing `app.authenticate` and request.userId, validate
params/body with exported schemas, and reject extra fields. URL boardId is only
an expected ownership constraint, never the source of Board authority. Explicitly
select DTO fields and convert dates with toISOString; no HTTP serializer or error
handler is supplied in this phase. Preserve existing authentication behavior.

## Validation and agreed provisional limits

- Title trimmed before validation/storage; max 255 UTF-16 code units, min 1.
- Empty string and whitespace-only produce their distinct Gherkin messages.
- Max 500 Cards per List; duplicate titles permitted. No Unicode normalization,
  case folding, title uniqueness policy, or fields beyond create title added.
- Limits were provisionally approved by the user, not edited into PO features.
- DB must agree with JavaScript trim and UTF-16 counting. PostgreSQL char_length
  counts Unicode characters differently for supplementary code points. Do not
  present char_length(title) <= 255 as equivalent; review an exact compatible
  constraint/validation strategy before production schema approval.

## Transaction and ownership sequence

1. Validate trusted actor and strict service input before opening transaction.
2. Resolve List from tx.resources to obtain authoritative Board.
3. Lock that Board row until commit/rollback. If absent, explicit Board 404.
4. Read List again; missing List is explicit 404. Changed Board fails 403 rather
   than following it while holding a different Board lock.
5. Instantiate the REAL `createBoardAuthorization(tx)` from 009 and call
   runAuthorized with `card.create`, List target and expected URL Board.
6. Read scoped count and greatest key, check limit, allocate/validate a next key,
   and insert with resolved Board/List. Return only after transaction resolves.

009 actually executes `SELECT id, name FROM boards WHERE id = $1 FOR UPDATE`
inside BEGIN, before callback readers and membership writes; commit follows
callback. Card's port is compatible with this lock convention. Bind all Card
readers/stats/writes to the SAME transaction client and take the same Board row
lock. Other writers (010 List delete/rename, future Card writers and membership
changes) must coordinate under it. No List lock before Board lock; review lock
order and ownership change protocol across owners before adapters land.

The initial List read is deliberately before Board lock, so it must be rechecked.
Use an isolation/read strategy that sees revocation committed before lock
acquisition (009 currently uses PostgreSQL default READ COMMITTED); do not assume
an earlier snapshot remains valid. A tx-bound guard does not acquire permission
locks by itself. Direct SQL writers outside the convention are not covered.
No concurrency/isolation/rollback claim is established by the unit fixture.

Adapter must enforce scoped insert and FK integrity, unique(List, position),
commit/rollback semantics, and safe errors for DB conflicts. Coordinate List
deletion and inserts with 010; do not silently copy the cascade from draft 009.
Reviewed Card schema proposal: UUID id, list_id FK to agreed 010 List, title,
position in pending key representation, created_at and updated_at. List schema
belongs to 010. Migration/deployment reconciliation belongs to the next phase.

## Ordering contract, still pending production selection

Key is generic and must be JSON-safe, non-null and non-undefined: this change does not choose numeric/string representation,
alphabet, precision, library, initial key, encoding or production algorithm.
allocateAfter(null) means empty List; otherwise pass the exact greatest stored
key under the agreed order. Allocator must validate persisted/generated keys.
compare returns a finite negative/zero/positive value and must define a total
order matching DB ORDER BY, maximum lookup and uniqueness semantics. A next key
must compare strictly greater than lastKey; service rejects invalid/equal/earlier
keys and non-finite comparator results before insert.

count=0 iff lastKey=null. Count must be a nonnegative safe integer. Service does
not calculate positions from count or integer defaults, compact gaps or rebalance.
Before production, confirm the process algorithm, key validity/serialization,
comparison/collation, exhaustion behavior, uniqueness and retry strategy with
Thuật. JSON-safe DTO representation must be agreed along with Key. If using text,
explicitly choose DB collation matching the allocator; never rely on locale
defaults. If allocating fails, abort the transaction; no fallback integer keys.

Tests use scripted keys/comparator exclusively to verify input/output delegation.
They do not prove a fractional indexing algorithm or production key properties.

## Resource errors and PO alignment

`CardCreateError` carries statusCode/code/message. Expected mappings for the
future HTTP adapter:

| Status | Error |
| --- | --- |
| 400 | VALIDATION_ERROR (including strict fields, title and UUID selectors) |
| 404 | LIST_NOT_FOUND from explicit initial/post-lock existence checks |
| 404 | BOARD_NOT_FOUND if locking resolved Board reports missing |
| 409 | CARD_LIMIT_REACHED, Gherkin limit message |
| 503 | CARD_ORDER_UNAVAILABLE (invalid stats/key/order) |
| 401/403/503 | Preserve BoardAuthorizationError from canonical guard |

Repository/allocator unexpected failures propagate; the future HTTP boundary must
sanitize them, never expose exception text. Create failure UI message remains
"Đã xảy ra lỗi trong quá trình tạo thẻ. Vui lòng thử lại sau." as in the feature.

PO phan_quyen.feature explicitly requires 404 for missing resources (currently
missing List update, Card delete and Board delete scenarios). 009 operations
already perform explicit existence checks, but canonical guard itself returns
403 for BOTH absent ownership resources and permission denial. This service
uses explicit existence checks to distinguish known missing resources and keeps
all guard 403 errors unchanged. A later guard read that sees missing List still
returns 403; tested and recorded as dependency, not silently converted.
Thuật must settle a typed missing-resource contract in 009 and consistent API
mapping, with review of existence disclosure semantics. Do not map every 403 to
404 or change PO feature. Ordinary role denial, nonmembership, wrong Board and
ownership mismatch remain 403. Reader failure in guard remains 503.

## Validation and next owner boundary

Unit tests exercise the real 009 guard with synthetic readers, title boundaries
(including surrogate pairs), trusted actor/strict input, role matrix, ownership
rereads, empty/nonempty append delegation, 499/500 boundary, duplicate titles,
invalid stats/allocator outputs, and failures before/during/after callback.
They assert no write after rejection, not real rollback of a completed insert.

Checks run in this phase (2026-10-30), without DB tests/connections:

- API non-DB regression with explicit `--config vitest.config.ts`: 21 files,
  396/396 tests passed (Card suite then contained 62 tests).
- Final targeted Card suite after adding two reserved-sentinel cases: 64/64 passed.
- Final API typecheck, lint and TypeScript build passed. Lint retains one baseline
  unused `params` warning at `tests/authorization/middleware.test.ts:7`.
- Diff whitespace check passed, including new files via read-only no-index check.
  Git reports only automatic LF/CRLF conversion warnings for the new files.
- No current baseline test failures observed; diagnostics passed in this run.

Thuật's remaining work: agree 010 List foundation, resolve guard missing-resource
contract, select allocator/order representation from process requirements, build
real transaction adapter/schema/reviewed additive migration, map DTO/errors in
HTTP adapter, verify DB constraints/commit/rollback/concurrent creation/limit race/
membership revocation/List deletion with real PostgreSQL, then wire real
dependencies into production. Do not claim this phase completes Issue #27 or all
PO Gherkin scenarios on a database. Production wiring stays unchanged.

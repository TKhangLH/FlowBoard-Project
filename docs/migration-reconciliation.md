# Reconciling the auth and workspace migration histories

This is a local-only, fail-closed reconciliation for PR #63. It is not approval to
run anything against Supabase or a deployed database. Deployment status of main's
`0000_initial.sql` is unknown. Stop application writers and other migration tools
before running reconciliation. Back up the database and rehearse on a disposable
local copy first.

## Preserved evidence and supported histories

- `apps/api/drizzle/0000_initial.sql` is byte-for-byte the file from main
  `635dbe6`. It contains DROP TABLE CASCADE. The reconciliation runner reads its
  hash as evidence but NEVER executes this file.
- The auth SQL files `0000_lush_nick_fury.sql` and `0001_old_the_spike.sql`
  remain unchanged from `7a2e861`.
- `drizzle/history/auth-journal.json` and `workspace-journal.json` preserve the
  respective original journals. No historical entries are inserted into the DB.
- The root `drizzle/meta/_journal.json` and snapshots describe the auth lineage
  plus the additive workspace schema. They are NOT a unified deployment history.
  Do not run a generic Drizzle migrator or `drizzle-kit push` against an existing
  DB to bypass the reconciliation checks. Existing PostgreSQL auth tests still
  exercise that root journal in their own empty temporary schema.
- The supported command is `pnpm --filter @flowboard/api db:migrate`. It uses
  `src/db/reconcile.ts`, not timestamp-based Drizzle migration selection.

| Baseline | Required evidence | Actual SQL executed |
| --- | --- | --- |
| Empty | Empty public catalog; no historical ledger/metadata objects; no custom schemas/functions/types | Auth 0000 + auth 0001 + additive 0002_workspace |
| Auth | Exactly two ledger rows with original hashes/timestamps; exact auth catalog | Only 0002_workspace |
| Workspace main | Exactly one ledger row with original hash/timestamp; exact workspace catalog | Only reconcile/workspace-to-auth.sql |
| SQL manually applied / ledger missing | Not supported for in-place reconciliation | None; stop |
| Partial, mixed, altered, additional history or schema | Not supported | None; stop |

Historical timestamps are `1793086805087`, `1793089913902` (auth), and
`1793120000000` (workspace). Only hashes of the exact historical SQL, with Git LF
or CRLF checkout encoding, are accepted. Hashes alone are insufficient: catalog
definitions must also match.

The committed `drizzle/reconcile/baselines.json` contains catalog-only fixtures
captured from PostgreSQL 18 using actual historical migration execution in fresh
local databases. It checks column types/nullability/default expressions, primary
and foreign keys, CHECK definitions and validation, index definitions/readiness,
relations, RLS and unexpected policies/triggers/functions/schemas/types. It does
not infer a baseline from table names or use IF NOT EXISTS to hide mismatches.
Different PostgreSQL catalog formatting may fail closed and needs review.
Do not regenerate these signatures from the database you are trying to admit.

The workspace route retains main's existing `users.id` UUID default and standalone
slug unique index. The auth/empty route retains auth's no-default `users.id` and
uses a slug UNIQUE constraint. Both final catalog variants are explicit; existing
defaults/indexes are not rewritten merely to make snapshots identical.

## Atomicity and reruns

The runner takes a transaction advisory lock, validates history and catalog,
locks existing application tables, validates again, executes the selected additive
steps, validates the final catalog and writes one version-1 receipt to
`drizzle.flowboard_reconciliation`. All changes and the receipt commit together.
Errors roll back the operation. Never edit the old `__drizzle_migrations` rows.
For empty DBs, no historical Drizzle ledger is manufactured: the receipt records
the actually executed reconciliation and its plan hash.

A rerun with the same receipt, history and final catalog is a no-op. A changed
plan, changed catalog or unknown receipt stops. Subsequent schema changes require
a new reviewed reconciliation/version; this runner is not a general future
migration framework. `db:generate` alone does not authorize deployment of its SQL.

The advisory lock coordinates this runner only. Other migration tools must be
stopped; it is not a lock shared with Drizzle's historical migrator.

## Local command and configuration

Provide process environment explicitly; no `.env` loading is performed:

- `NODE_ENV=development`, `AUTH_ALLOW_LOCAL_DATABASE=true` and a `DATABASE_URL`
  naming a loopback `flowboard_local_*` database; or
- `NODE_ENV=test`, `AUTH_ALLOW_LOCAL_DATABASE=true` and `AUTH_TEST_DATABASE_URL`
  naming a loopback `flowboard_test_*` database.

Never paste credentials into reports or commit them. The existing isolated-DB
guard rejects external hosts and connection query parameters. The CLI prints
only baseline/change status or a sanitized failure.

## Manual SQL / unsupported baseline: conversion procedure

The current command intentionally has no `--assume-baseline`, ledger repair or
force option. A structurally similar DB without trusted history is not accepted.

1. Stop writers. Preserve an independent backup, schema-only export, original SQL
   deployment files and existing migration metadata. Do not run historical DROP
   migrations to manufacture a ledger and do not insert hashes/timestamps.
2. On an isolated local copy, compare the catalog with the supported baseline:
   types, defaults, nullability, CHECK expressions, indexes, foreign keys, RLS,
   triggers and any external references. Inventory tables outside these five.
3. For the currently supported conversion, create a separate **empty** local DB
   and run `db:migrate` there. This produces a real empty-baseline receipt.
4. Prepare a reviewed data-transfer mapping with explicit columns and preserved
   IDs. Insert `users` first, then `workspaces`, then `workspace_members`; copy
   `login_attempts` and `refresh_tokens` only if their source structures and session
   semantics have been verified. Map missing counters to 0 and lock timestamps
   to NULL explicitly; never silently discard existing lock/session state.
5. Transfer in a transaction with target constraints enabled. Check row counts,
   IDs, original values, ownership/membership references, normalized-email and
   slug uniqueness. Resolve invalid source data with approval; do not disable
   constraints or overwrite rows to force a pass. Roll back on mismatch.
6. Verify auth/workspace behavior on the new DB before a separately approved
   cutover. Keep the source unchanged for rollback. Do not copy the old ledger or
   fabricate historical entries in the new DB.

This data transfer/cutover is a documented operator procedure, not an implemented
or tested automatic converter. If in-place conversion is required, stop and design
a separate reviewed additive migration for the observed baseline; do not weaken
the gate or rewrite applied history.

## Verification

`pnpm --filter @flowboard/api test:reconciliation` requires the guarded local test
URL. It creates uniquely named disposable databases and uses the real historical
Drizzle migrator to produce historical ledger rows. The historical DROP SQL is
executed only by the fixture builder after proving that its owned DB is empty.
The tests never seed a successful baseline by fabricating ledger rows.

Tests cover empty/auth/workspace upgrades, preservation of users and existing
workspace/membership rows, preservation of auth counters/attempts/refresh records,
unchanged historical ledgers, final structure, reruns, concurrent runs and rollback
on real PostgreSQL permission failure. Negative tests cover missing ledger,
changed hash/default/CHECK/index, extra triggers and drift after reconciliation.
Missing-ledger tests model manual SQL by removing metadata only in a disposable
fixture, then asserting that the real runner refuses without changing data/schema.

The existing 11 PostgreSQL auth tests and 7 additive SQL upgrade tests have their
own narrower coverage; they do not replace these reconciliation tests. None of
these tests establish the deployment history or state of a remote database.

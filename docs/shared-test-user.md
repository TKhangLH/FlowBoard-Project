# Create one shared-database FlowBoard test user

This is an explicit write to `public.users`, not Supabase Auth account creation.
The script does not create workspaces, memberships, administrator roles or verified
email status. It never loads `.env`, takes no password CLI arguments, and does not
run migrations or cleanup. The local-only `user:local` command is unchanged.

Required process variables:

- `DATABASE_URL`: intended database connection.
- `FLOWBOARD_TEST_USER_ALLOW_SHARED_DB=true`: explicit opt-in before pool creation.
- `FLOWBOARD_TEST_USER_EMAIL`, `FLOWBOARD_TEST_USER_NAME`: synthetic identifiers.
- `FLOWBOARD_TEST_USER_PASSWORD`: 8–1024 characters, including upper/lowercase,
  digit and a symbol (same creation policy as `user:local`).

Email follows login normalization: trim, lowercase, at most 254 characters, Zod
email validation. Password hashing uses the existing Argon2id implementation with
the application's default costs (19456 KiB, time 2, parallelism 1).

Hashing completes before connecting. One client starts a transaction, selects
`public` explicitly and takes a SHARE ROW EXCLUSIVE lock on `public.users` before
checking `lower(btrim(email))`. This briefly blocks other user-table writers;
lock wait is bounded to five seconds. On duplicate email it rolls back without
INSERT/UPDATE/UPSERT. Otherwise it inserts one unverified user and commits.
The account remains until separately reviewed removal; there is no auto-delete.

The table lock covers all of `public.users`, not just the requested email. Plain
SELECT remains allowed; INSERT/UPDATE/DELETE on other users must wait. Login can
read users but its login-state UPDATE may wait, prolonging its transaction and any
attempt-row locks. The lock is held from LOCK until COMMIT/ROLLBACK (or connection
termination), across only duplicate lookup and INSERT. Argon2, including the dummy
hash, completes before the pool is created. The 5-second lock timeout bounds lock
acquisition, not total transaction duration; the 10-second statement timeout is per
statement. Existing triggers can extend the INSERT. Use this low-volume operator
tool outside busy login periods; it is not a public registration endpoint.

Run `pnpm --filter @flowboard/api test:shared-user:db` with the guarded
`AUTH_TEST_DATABASE_URL`, `NODE_ENV=test`, `AUTH_ALLOW_LOCAL_DATABASE=true` for real
PostgreSQL integration coverage. Each test creates a uniquely named local test
database; teardown removes only that disposable database and synthetic fixtures,
never a shared account. Coverage includes concurrent normalized duplicates, actual
trigger failure/rollback, lock timeout (55P03), and no remaining worker sessions.

The script emits only success/failure and an allowlisted error code. If connection
loss occurs during COMMIT, or teardown fails after COMMIT, a failure may be reported
even though the account was created. Do not assume failure means absence. A rerun
with the same email refuses an existing user instead of changing its password.

## PowerShell from repository root

Enter the connection URL and password interactively. Neither secret is a CLI
argument or a literal in command history. Do not enable shell transcription or
print process environment variables. The managed plaintext strings required by
Node's process environment cannot be guaranteed to be zeroed, but the temporary
unmanaged buffers are zeroed and environment variables are removed in finally.

```powershell
$dbSecret = $null
$passwordSecret = $null
$dbBuffer = [IntPtr]::Zero
$passwordBuffer = [IntPtr]::Zero
try {
    $dbSecret = Read-Host 'DATABASE_URL for the intended database' -AsSecureString
    $passwordSecret = Read-Host 'Password for the synthetic FlowBoard account' -AsSecureString
    $dbBuffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($dbSecret)
    $passwordBuffer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($passwordSecret)
    $env:DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($dbBuffer)
    $env:FLOWBOARD_TEST_USER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordBuffer)
    $env:FLOWBOARD_TEST_USER_EMAIL = 'flowboard-test-' + [guid]::NewGuid().ToString('N') + '@example.invalid'
    $env:FLOWBOARD_TEST_USER_NAME = 'Synthetic FlowBoard Test User'
    # This synthetic identifier is safe to retain for login; never print the password.
    Write-Host ('Test email: ' + $env:FLOWBOARD_TEST_USER_EMAIL)
    $env:FLOWBOARD_TEST_USER_ALLOW_SHARED_DB = 'true'
    pnpm.cmd --filter @flowboard/api run user:shared-test
    if ($LASTEXITCODE -ne 0) { throw 'Account creation failed; review the safe error code.' }
}
finally {
    Remove-Item Env:DATABASE_URL, Env:FLOWBOARD_TEST_USER_PASSWORD,
        Env:FLOWBOARD_TEST_USER_ALLOW_SHARED_DB, Env:FLOWBOARD_TEST_USER_EMAIL,
        Env:FLOWBOARD_TEST_USER_NAME -ErrorAction SilentlyContinue
    if ($dbBuffer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($dbBuffer) }
    if ($passwordBuffer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordBuffer) }
    if ($null -ne $dbSecret) { $dbSecret.Dispose() }
    if ($null -ne $passwordSecret) { $passwordSecret.Dispose() }
    Remove-Variable dbSecret,passwordSecret,dbBuffer,passwordBuffer -ErrorAction SilentlyContinue
}
```

The fixture tests exercise the service with an in-memory client, not a shared DB.
They verify real Argon2id hashing, normalization, duplicate refusal, transaction
rollback and lifecycle/opt-in behavior. They do not establish permissions, triggers
or connectivity of any Supabase project. Existing database triggers may have their
own effects; this script itself writes only one `users` row.

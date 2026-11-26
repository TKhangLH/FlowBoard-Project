import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const backup = read('../workflows/database-backup.yml');
const action = () => read('../actions/setup-postgres-client/action.yml');
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';

// Exercise the actual version-check shell, without APT, credentials or a database.
const versionCheck = () => {
  const source = action();
  const marker = '      - name: Verify PostgreSQL 18';
  const step = source.slice(source.indexOf(marker));
  assert.ok(source.includes(marker), 'version-check step must exist');
  return step.split('        run: |\n')[1].split('\n')
    .filter(line => line.startsWith('          ')).map(line => line.slice(10)).join('\n');
};

test('backup uses shared installer under monitored postgres step, before backup', () => {
  assert.match(backup, /id: postgres\s+uses: \.\/\.github\/actions\/setup-postgres-client/);
  assert.ok(backup.indexOf('id: postgres') < backup.indexOf('id: runner'));
  assert.match(backup, /BACKUP_PG_BIN: \/usr\/lib\/postgresql\/18\/bin/);
  assert.match(backup, /name: Notify preparation failure\s+if: failure\(\)/);
  assert.match(backup, /BACKUP_STEP_OUTCOMES: \$\{\{ toJSON\(steps\) \}\}/);
  assert.doesNotMatch(backup, /continue-on-error:/);
});

test('installer uses signed HTTPS noble PGDG, updates index and installs only client 18', () => {
  const source = action();
  assert.match(source, /https:\/\/www\.postgresql\.org\/media\/keys\/ACCC4CF8\.asc/);
  assert.match(source, /curl --fail --silent --show-error --location/);
  assert.match(source, /deb \[signed-by=\/usr\/share\/postgresql-common\/pgdg\/apt\.postgresql\.org\.asc\] https:\/\/apt\.postgresql\.org\/pub\/repos\/apt noble-pgdg main/);
  const repository = source.indexOf('sudo tee /etc/apt/sources.list.d/pgdg.list');
  const update = source.indexOf('sudo apt-get update', repository);
  const install = source.indexOf('sudo apt-get install -y --no-install-recommends postgresql-client-18', update);
  assert.ok(repository >= 0 && update > repository && install > update);
  assert.match(source, /echo '\/usr\/lib\/postgresql\/18\/bin' >> "\$GITHUB_PATH"/);
  assert.match(source, /export PATH="\/usr\/lib\/postgresql\/18\/bin:\$PATH"/);
  assert.doesNotMatch(source, /apt-key|trusted=yes|allow-unauthenticated|continue-on-error|\|\| true/);
});

for (const [version, status] of [
  ['pg_dump (PostgreSQL) 18.0', 0],
  ['pg_dump (PostgreSQL) 18.4 (Ubuntu 18.4-1.pgdg24.04+1)', 0],
  ['pg_dump (PostgreSQL) 17.9', 1],
  ['pg_dump (PostgreSQL) 19.0', 1],
  ['pg_dump (PostgreSQL) 180.0', 1],
  ['unexpected version', 1],
]) {
  test(`actual version guard: ${version}`, () => {
    const result = spawnSync(bash, ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c',
      `pg_dump() { printf '%s\\n' '${version}'; }\n${versionCheck()}`], { encoding: 'utf8' });
    assert.equal(result.status, status, result.stderr || String(result.error));
    assert.ok(result.stdout.includes(version));
  });
}

test('pg_dump execution failure aborts version step', () => {
  const result = spawnSync(bash, ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c',
    `pg_dump() { return 42; }\n${versionCheck()}`], { encoding: 'utf8' });
  assert.equal(result.status, 42, result.stderr || String(result.error));
});

test('independent Ubuntu 24.04 workflow runs same installer without environment or secrets', () => {
  const source = read('../workflows/postgres-client-check.yml');
  assert.match(source, /pull_request:/);
  assert.match(source, /workflow_dispatch:/);
  assert.match(source, /runs-on: ubuntu-24\.04/);
  assert.match(source, /uses: \.\/\.github\/actions\/setup-postgres-client/);
  assert.match(source, /node --test \.github\/tests\/postgres-client\.test\.mjs/);
  assert.doesNotMatch(source, /secrets\.|environment:|BACKUP_DB_URL|BACKUP_STORAGE_TOKEN|pnpm.*backup|schedule:/);
});

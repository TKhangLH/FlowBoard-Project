import { describe, expect, it } from 'vitest';
import { requireDisposableBoardDatabase } from '../disposable-db-guard.js';

const runId = 'a'.repeat(32);
const safe = () => ({ NODE_ENV: 'test', PBI009_ALLOW_DISPOSABLE: 'true', PBI009_DISPOSABLE_ID: runId,
  PBI009_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test_pbi009_${runId}` });
describe('PBI-009 disposable database guard', () => {
  it('accepts only an explicitly generated loopback target without reading other database settings', () => {
    const env = safe();
    for (const key of ['DATABASE_URL', 'AUTH_TEST_DATABASE_URL', 'PGHOST', 'PGPASSWORD', 'PGSERVICE']) {
      Object.defineProperty(env, key, { get() { throw new Error('Forbidden environment access'); } });
    }
    expect(requireDisposableBoardDatabase(env).runId).toBe(runId);
  });
  it.each([
    { PBI009_TEST_DATABASE_URL: undefined }, { PBI009_DISPOSABLE_ID: undefined },
    { PBI009_ALLOW_DISPOSABLE: 'false' }, { NODE_ENV: 'production' },
    { PBI009_TEST_DATABASE_URL: `postgresql://flowboard_disposable@remote.invalid:54321/flowboard_test_pbi009_${runId}` },
    { PBI009_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test_pbi009_${'b'.repeat(32)}` },
    { PBI009_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test_pbi009_${runId}?host=remote.invalid` },
    { PBI009_TEST_DATABASE_URL: 'postgresql://flowboard_disposable@127.0.0.1:54321/postgres' },
  ])('rejects missing opt-in and unsafe or mismatched targets: %j', override => {
    expect(() => requireDisposableBoardDatabase({ ...safe(), ...override })).toThrow();
  });
});

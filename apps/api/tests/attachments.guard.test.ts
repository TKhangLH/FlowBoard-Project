import { describe, it, expect } from 'vitest';
import { requirePbi046Database } from './pbi046-disposable-guard.js';
describe('PBI-046 disposable guard', () => {
  const runId = 'a'.repeat(32);
  const fixture = { NODE_ENV: 'test', PBI046_ALLOW_DISPOSABLE: 'true', PBI046_DISPOSABLE_ID: runId,
    PBI046_TEST_DATABASE_URL: `postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test_pbi046_${runId}` };
  it('accepts only the dedicated launcher-shaped URL', () => {
    expect(requirePbi046Database(fixture).runId).toBe(runId);
  });
  it.each([
    {}, { ...fixture, PBI046_ALLOW_DISPOSABLE: 'false' }, { ...fixture, NODE_ENV: 'production' },
    { ...fixture, PBI046_TEST_DATABASE_URL: 'postgresql://external.invalid/production' },
    { ...fixture, PBI046_TEST_DATABASE_URL: 'postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test' },
  ])('rejects unsafe scope %# without revealing configuration', env => {
    expect(() => requirePbi046Database(env)).toThrow();
  });
});

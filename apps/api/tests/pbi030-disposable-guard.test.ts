import { describe, expect, it } from 'vitest';
import { requirePbi030Database } from './pbi030-disposable-guard.js';

const runId = '0123456789abcdef0123456789abcdef';
const connectionString = `postgresql://flowboard_disposable@127.0.0.1:54321/flowboard_test_pbi030_${runId}`;
const environment = {
  NODE_ENV: 'test', PBI030_ALLOW_DISPOSABLE: 'true',
  PBI030_DISPOSABLE_ID: runId, PBI030_TEST_DATABASE_URL: connectionString,
};

describe('PBI-030 disposable database guard (no database connection)', () => {
  it('accepts only the dedicated launcher namespace', () => {
    expect(requirePbi030Database(environment)).toEqual({ connectionString, runId });
  });

  it.each([
    {},
    { NODE_ENV: 'development' },
    { PBI030_ALLOW_DISPOSABLE: 'false' },
    { PBI030_DISPOSABLE_ID: undefined },
    { PBI030_DISPOSABLE_ID: 'invalid' },
    { PBI030_TEST_DATABASE_URL: connectionString.replace('127.0.0.1', 'localhost') },
    { PBI030_TEST_DATABASE_URL: connectionString.replace('127.0.0.1', '192.0.2.1') },
    { PBI030_TEST_DATABASE_URL: connectionString.replace(':54321', '') },
    { PBI030_TEST_DATABASE_URL: connectionString.replace('flowboard_disposable', 'other') },
    { PBI030_TEST_DATABASE_URL: connectionString.replace('pbi030_', 'card_') },
    { PBI030_TEST_DATABASE_URL: `${connectionString}?options=unexpected` },
  ])('rejects missing opt-in, wrong identity or unsafe connection (%#)', override => {
    expect(() => requirePbi030Database(Object.keys(override).length ? { ...environment, ...override } : {})).toThrow();
  });
});

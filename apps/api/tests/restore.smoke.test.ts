import { expect, it } from 'vitest';
import { apiSmoke } from '../src/restore/smoke.js';
it('TC29 unavailable test credentials return BLOCKED without starting API', async () => {
  expect(await apiSmoke(undefined as never, '')()).toEqual({ status: 'BLOCKED' });
});

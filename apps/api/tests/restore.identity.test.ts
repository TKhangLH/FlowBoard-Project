import { expect, it, vi } from 'vitest';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
vi.mock('node:fs/promises', async original => ({ ...await original<typeof import('node:fs/promises')>(), realpath: async (path: string) => path }));
const processCheck = vi.hoisted(() => vi.fn(async () => ({ started: 1800000000 })));
vi.mock('../src/restore/identity.js', () => ({ verifyClusterProcess: processCheck }));
import { PostgresRestore } from '../src/restore/pg.js';
const id = 'a'.repeat(32);
const data = join(tmpdir(), 'flowboard-pbi036-synthetic', 'data');
const base = { db: `flowboard_restore_${id}`, actor: 'flowboard_disposable', cluster: `flowboard_pbi036_${id}`, directory: data,
  host: '127.0.0.1', port: 5433, marker: `pbi036:${id}`, version: '180006', listeners: '127.0.0.1', started: '1800000000' };
it.each([{ version: '170006' }, { version: '190000' }, { listeners: '*' }, { host: '10.0.0.1' }, { port: 55432 },
  { cluster: 'shared' }, { marker: null }, { started: '1800000010' }, { directory: '/shared' }])('rejects mismatched identity before restore (%#)', async change => {
  const adapter = new PostgresRestore(`postgresql://flowboard_disposable@127.0.0.1:5433/flowboard_restore_${id}`, id, data, 'synthetic-bin');
  const query = vi.spyOn(adapter.pool, 'query').mockResolvedValue({ rows: [{ ...base, ...change }] } as never);
  try { await expect(adapter.guard()).rejects.toThrow('UNSAFE_DESTINATION'); expect(query).toHaveBeenCalledTimes(1); }
  finally { await adapter.close(); }
});
it('fails closed before any database query if the OS process cannot be verified', async () => {
  const adapter = new PostgresRestore(`postgresql://flowboard_disposable@127.0.0.1:5433/flowboard_restore_${id}`, id, data, 'synthetic-bin');
  processCheck.mockRejectedValueOnce(new Error('synthetic secret process error'));
  const query = vi.spyOn(adapter.pool, 'query');
  try { await expect(adapter.guard()).rejects.toThrow('DESTINATION_UNAVAILABLE'); expect(query).not.toHaveBeenCalled(); }
  finally { await adapter.close(); }
});

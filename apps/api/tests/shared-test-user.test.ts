import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type pg from 'pg';
import { expect, it, vi } from 'vitest';
import { createSharedTestUser } from '../scripts/lib/shared-test-user.js';

const input = () => ({ DATABASE_URL: 'postgresql://localhost/flowboard_test_fixture',
  FLOWBOARD_TEST_USER_ALLOW_SHARED_DB: 'true', FLOWBOARD_TEST_USER_EMAIL: '  Fixture@Example.invalid  ',
  FLOWBOARD_TEST_USER_NAME: ' Synthetic Test User ',
  FLOWBOARD_TEST_USER_PASSWORD: `Aa1!${randomBytes(18).toString('hex')}` });

function fixture(initial: Record<string, unknown>[] = [], failAt?: string) {
  let rows = structuredClone(initial);
  let before: typeof rows = [];
  const commands: string[] = [];
  const client = Object.assign(new EventEmitter(), {
    release: vi.fn(),
    query: vi.fn(async (query: string | { text: string }, values: unknown[] = []) => {
      const text = typeof query === 'string' ? query : query.text;
      commands.push(text);
      if (failAt && text.startsWith(failAt)) throw Object.assign(new Error('PRIVATE_ERROR_DETAILS'), { code: '23514' });
      if (text === 'BEGIN') before = structuredClone(rows);
      if (text === 'ROLLBACK') rows = before;
      if (text.startsWith('select')) return { rows: rows.filter(r => String(r.email).trim().toLowerCase() === values[0]).map(r => [r.id]) };
      if (text.startsWith('insert')) {
        const columns = text.match(/\(([^)]+)\) values/)![1].split(',').map(s => s.trim().replaceAll('"', ''));
        const expressions = text.match(/values \(([^)]+)\)/)![1].split(',').map(s => s.trim());
        const row: Record<string, unknown> = {};
        columns.forEach((column, i) => { if (expressions[i].startsWith('$')) row[column] = values[Number(expressions[i].slice(1)) - 1]; });
        rows.push(row);
      }
      return { rows: [] };
    }),
  });
  const pool = Object.assign(new EventEmitter(), { connect: vi.fn(async () => client), end: vi.fn(async () => {}) });
  const makePool = vi.fn(() => pool as unknown as pg.Pool);
  return { client, pool, makePool, commands, rows: () => rows };
}

it('requires opt-in before constructing a pool', async () => {
  const f = fixture();
  expect(await createSharedTestUser({ ...input(), FLOWBOARD_TEST_USER_ALLOW_SHARED_DB: undefined }, f))
    .toEqual({ ok: false, code: 'OPT_IN_REQUIRED' });
  expect(f.makePool).not.toHaveBeenCalled();
});

it.each(['invalid', `${'a'.repeat(255)}@example.invalid`])('rejects invalid auth email before connecting: %s', async email => {
  const f = fixture();
  expect(await createSharedTestUser({ ...input(), FLOWBOARD_TEST_USER_EMAIL: email }, f))
    .toEqual({ ok: false, code: 'INVALID_INPUT' });
  expect(f.makePool).not.toHaveBeenCalled();
});

it('inserts exactly one normalized, unverified user with a verifiable Argon2id hash', async () => {
  const f = fixture(); const env = input();
  expect(await createSharedTestUser(env, f)).toEqual({ ok: true, code: 'CREATED' });
  expect(f.rows()).toHaveLength(1);
  const row = f.rows()[0];
  expect(row.email).toBe('fixture@example.invalid');
  expect(row.full_name).toBe('Synthetic Test User');
  expect(row.email_verified_at).toBeNull();
  expect(String(row.password_hash).startsWith('$argon2id$')).toBe(true);
  expect(await argon2.verify(String(row.password_hash), env.FLOWBOARD_TEST_USER_PASSWORD)).toBe(true);
  expect(f.commands.filter(s => /^(insert|update|delete)/i.test(s))).toHaveLength(1);
  expect(f.commands.some(s => /workspace|membership|upsert|on conflict/i.test(s))).toBe(false);
  expect(f.commands.at(-1)).toBe('COMMIT');
  expect(f.client.release).toHaveBeenCalledTimes(1);
  expect(f.pool.end).toHaveBeenCalledTimes(1);
});

it('does not overwrite an existing email after normalization', async () => {
  const original = { id: 'synthetic-existing', email: ' FIXTURE@example.invalid ', password_hash: 'preserve-existing', full_name: 'Existing' };
  const f = fixture([original]);
  expect(await createSharedTestUser(input(), f)).toEqual({ ok: false, code: 'EMAIL_EXISTS' });
  expect(f.rows()).toEqual([original]);
  expect(f.commands.some(s => /^(insert|update|delete)/i.test(s))).toBe(false);
  expect(f.commands.at(-1)).toBe('ROLLBACK');
  expect(f.pool.end).toHaveBeenCalledTimes(1);
});

it.each(['insert', 'COMMIT'])('rolls back on %s failure and returns only a safe code', async failAt => {
  const f = fixture([], failAt);
  expect(await createSharedTestUser(input(), f)).toEqual({ ok: false, code: '23514' });
  expect(f.rows()).toEqual([]);
  expect(f.commands.at(-1)).toBe('ROLLBACK');
  expect(f.client.release).toHaveBeenCalledWith(true);
  expect(f.pool.end).toHaveBeenCalledTimes(1);
});

it('closes the pool when connecting fails', async () => {
  const f = fixture();
  f.pool.connect.mockRejectedValueOnce(Object.assign(new Error('PRIVATE_URL'), { code: 'ECONNREFUSED' }));
  expect(await createSharedTestUser(input(), f)).toEqual({ ok: false, code: 'ECONNREFUSED' });
  expect(f.client.release).not.toHaveBeenCalled();
  expect(f.pool.end).toHaveBeenCalledTimes(1);
});

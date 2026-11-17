import { describe, expect, it } from 'vitest';
import { atStep, safeFailure } from '../src/diagnostics.js';
import { buildApp } from '../src/app.js';
import type { Repository, Transaction } from '../src/repository.js';
import { config, fixtureUser, MemoryRepository, origin } from './helpers.js';

describe('safe failure diagnostics', () => {
  it('extracts allowlisted nested codes without forwarding private fields', () => {
    const raw = new Error('postgresql://private SQL password JWT cookie', {
      cause: { code: '28P01', detail: 'private email', parameters: ['secret'] },
    });
    expect(safeFailure(raw)).toEqual({ step: 'request', code: '28P01' });
    expect(safeFailure({ code: 'SECRET' })).toEqual({ step: 'request', code: 'UNKNOWN' });
    const cycle = { cause: {} }; cycle.cause = cycle;
    expect(safeFailure(cycle).code).toBe('UNKNOWN');
    expect(safeFailure({ get cause() { throw new Error('secret'); } }).code).toBe('UNKNOWN');
  });
  it('preserves the failing inner step through transaction wrappers', async () => {
    try {
      await atStep('login.transaction', () => atStep('login.insert_refresh', async () => {
        throw { cause: { code: '42P01' } };
      }));
      expect.fail('must fail');
    } catch (error) {
      expect(safeFailure(error)).toEqual({ step: 'login.insert_refresh', code: '42P01' });
    }
  });
  it.each([
    ['lockAttempt', 'login.lock_attempt'], ['findUser', 'login.find_user'],
    ['saveAttempt', 'login.save_attempt'], ['saveLoginState', 'login.save_user'],
    ['insertRefresh', 'login.insert_refresh'], ['transaction', 'login.transaction'],
    ['verify', 'login.verify_password'],
  ] as const)('reports %s on HTTP failure, retaining generic response and rollback', async (method, step) => {
    const memory = new MemoryRepository();
    const user = fixtureUser('synthetic-hash'); memory.users.set(user.id, user);
    const fail = async () => { throw new Error('PRIVATE_SQL_AND_CONNECTION', { cause: {
      code: '42703', detail: user.email, parameters: ['PRIVATE_PASSWORD'],
    } }); };
    const repo: Repository = {
      userExists: memory.userExists.bind(memory), cleanupAttempts: memory.cleanupAttempts.bind(memory),
      transaction: work => method === 'transaction' ? fail() : memory.transaction(tx => {
        const wrapped: Transaction = { ...tx, ...(method in tx ? { [method]: fail } : {}) };
        return work(wrapped);
      }),
    };
    let logs = '';
    const app = await buildApp({ repo, config: config(), logger: true,
      logStream: { write(line) { logs += line; } },
      passwords: { hash: async () => 'synthetic', verify: method === 'verify' ? fail : async () => true } });
    try {
      const response = await app.inject({ method: 'POST', url: '/api/auth/login', headers: origin,
        payload: { email: user.email, password: 'PRIVATE_PASSWORD' } });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toEqual({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại.',
        },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(memory.attempts.size).toBe(0); expect(memory.refresh.size).toBe(0);
      const event = logs.split('\n').filter(Boolean).map(line => JSON.parse(line)).find(line => line.event === 'request_failed');
      expect(event).toMatchObject({ step, code: '42703' });
      for (const secret of ['PRIVATE_PASSWORD', 'PRIVATE_SQL_AND_CONNECTION', user.email]) {
        expect(logs).not.toContain(secret); expect(response.body).not.toContain(secret);
      }
    } finally { await app.close(); }
  });
});

import { EventEmitter } from 'node:events';
import type { QueryResult, QueryResultRow } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { runReadOnlyCheck } from '../src/db/read-only-check.js';
import type { InspectionClient } from '../src/db/inspect.js';

const privateError = () => Object.assign(new Error('PRIVATE_CONNECTION_PASSWORD_SQL_JWT_COOKIE'), {
  code: 'ECONNRESET', detail: 'PRIVATE_USER_EMAIL', parameters: ['PRIVATE_TOKEN'],
});

class FakeClient extends EventEmitter implements InspectionClient {
  commands: string[] = [];
  listenerCounts: number[] = [];
  onQuery: (text: string) => Promise<void> = async () => {};
  release = vi.fn<(destroy?: boolean) => void>();
  async query<Row extends QueryResultRow>(text: string): Promise<QueryResult<Row>> {
    this.commands.push(text);
    this.listenerCounts.push(this.listenerCount('error'));
    await this.onQuery(text);
    return { rows: [], rowCount: 0, command: '', oid: 0, fields: [] };
  }
}

function setup() {
  const client = new FakeClient();
  const pool = Object.assign(new EventEmitter(), {
    connect: vi.fn(async () => client), end: vi.fn(async () => {}),
  });
  const diagnostics: unknown[] = [];
  const output = (failure: unknown) => { diagnostics.push(failure); };
  const inspect = vi.fn(async (db: InspectionClient) => {
    await db.query('SELECT fixture_one');
    await db.query('SELECT fixture_two');
    return { problems: [] as string[] };
  });
  return { client, pool, diagnostics, output, inspect };
}

describe('db:check lifecycle (fake pool/client, no database)', () => {
  it('attaches listener before BEGIN and uses one READ ONLY transaction, release and end', async () => {
    const f = setup();
    const result = await runReadOnlyCheck(f.pool, f.inspect, f.output);
    expect(result).toEqual({ ok: true, report: { problems: [] } });
    expect(f.client.commands).toEqual(['BEGIN READ ONLY', 'SELECT fixture_one', 'SELECT fixture_two', 'ROLLBACK']);
    expect(f.pool.connect).toHaveBeenCalledTimes(1);
    expect(f.client.listenerCounts.every(n => n > 0)).toBe(true);
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(false);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
    expect(f.diagnostics).toEqual([]);
  });
  it('rolls back a rejected query, stops inspection, logs only allowlisted fields and closes', async () => {
    const f = setup();
    f.client.onQuery = async text => { if (text === 'SELECT fixture_one') throw privateError(); };
    const result = await runReadOnlyCheck(f.pool, f.inspect, f.output);
    expect(result).toEqual({ ok: false, report: undefined });
    expect(f.client.commands).toEqual(['BEGIN READ ONLY', 'SELECT fixture_one', 'ROLLBACK']);
    expect(f.diagnostics).toEqual([{ step: 'db.inspect', code: 'ECONNRESET' }]);
    expect(JSON.stringify(f.diagnostics)).not.toContain('PRIVATE');
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it('ends the pool after a rejected connect, without releasing a nonexistent client', async () => {
    const f = setup(); f.pool.connect.mockRejectedValue(privateError());
    expect((await runReadOnlyCheck(f.pool, f.inspect, f.output)).ok).toBe(false);
    expect(f.diagnostics).toEqual([{ step: 'db.connect', code: 'ECONNRESET' }]);
    expect(f.client.release).not.toHaveBeenCalled();
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it('does not inspect after BEGIN rejection, and destroys the client after cleanup', async () => {
    const f = setup();
    f.client.onQuery = async text => { if (text === 'BEGIN READ ONLY') throw privateError(); };
    expect((await runReadOnlyCheck(f.pool, f.inspect, f.output)).ok).toBe(false);
    expect(f.inspect).not.toHaveBeenCalled();
    expect(f.client.commands).toEqual(['BEGIN READ ONLY', 'ROLLBACK']);
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it.each(['BEGIN READ ONLY', 'SELECT fixture_one', 'ROLLBACK'])('interrupts a pending %s on async client error, destroys once and observes late rejection', async command => {
    const f = setup();
    let rejectPending!: (error: unknown) => void;
    f.client.onQuery = text => {
      if (text !== command) return Promise.resolve();
      setImmediate(() => {
        f.client.emit('error', privateError());
        f.client.emit('error', privateError()); // Repeated socket events must remain handled.
      });
      return new Promise<void>((_resolve, reject) => { rejectPending = reject; });
    };
    const result = await runReadOnlyCheck(f.pool, f.inspect, f.output);
    expect(result).toEqual({ ok: false, report: undefined });
    expect(f.client.commands.at(-1)).toBe(command); // No rollback/query on broken socket.
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
    expect(f.diagnostics).toEqual([{ step: command === 'ROLLBACK' ? 'db.rollback' : 'db.inspect', code: 'ECONNRESET' }]);
    rejectPending(privateError()); // The race must have a rejection handler on the losing promise.
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(() => f.client.emit('error', privateError())).not.toThrow();
    expect(JSON.stringify(f.diagnostics)).not.toContain('PRIVATE');
  });
  it('stops before the next query when an error event arrives between inspection queries', async () => {
    const f = setup();
    const result = await runReadOnlyCheck(f.pool, async db => {
      await db.query('SELECT fixture_one');
      f.client.emit('error', privateError());
      await db.query('SELECT must_not_run');
      return { problems: [] };
    }, f.output);
    expect(result.ok).toBe(false);
    expect(f.client.commands).toEqual(['BEGIN READ ONLY', 'SELECT fixture_one']);
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it('catches rollback rejection, destroys the client and still ends the pool', async () => {
    const f = setup();
    f.client.onQuery = async text => { if (text === 'ROLLBACK') throw privateError(); };
    const result = await runReadOnlyCheck(f.pool, f.inspect, f.output);
    expect(result).toEqual({ ok: false, report: undefined });
    expect(f.diagnostics).toEqual([{ step: 'db.rollback', code: 'ECONNRESET' }]);
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it.each(['release', 'end'] as const)('reports %s failure safely, with exactly one release and end attempt', async failure => {
    const f = setup();
    if (failure === 'release') f.client.release.mockImplementation(() => { throw privateError(); });
    else f.pool.end.mockRejectedValue(privateError());
    const result = await runReadOnlyCheck(f.pool, f.inspect, f.output);
    expect(result).toEqual({ ok: false, report: undefined });
    expect(f.diagnostics).toEqual([{ step: `db.${failure}`, code: 'ECONNRESET' }]);
    expect(f.client.release).toHaveBeenCalledTimes(1);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.diagnostics)).not.toContain('PRIVATE');
  });
  it('handles pool events and a throwing diagnostic sink without raw/uncaught errors', async () => {
    const f = setup();
    f.client.onQuery = async text => {
      if (text === 'BEGIN READ ONLY') f.pool.emit('error', privateError());
    };
    const result = await runReadOnlyCheck(f.pool, f.inspect, () => { throw privateError(); });
    expect(result.ok).toBe(false);
    expect(f.inspect).not.toHaveBeenCalled();
    expect(f.client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
  });
  it('retains safe client/pool listeners through teardown and reports late errors as failure', async () => {
    const f = setup();
    f.pool.end.mockImplementation(() => new Promise<void>(resolve => {
      setImmediate(() => {
        f.client.emit('error', privateError());
        f.pool.emit('error', privateError());
        resolve();
      });
    }));
    expect((await runReadOnlyCheck(f.pool, f.inspect, f.output)).ok).toBe(false);
    expect(f.client.release).toHaveBeenCalledTimes(1);
    expect(f.pool.end).toHaveBeenCalledTimes(1);
    expect(f.diagnostics).toEqual([{ step: 'db.end', code: 'ECONNRESET' }]);
    expect(() => f.pool.emit('error', privateError())).not.toThrow();
  });
});

import type { QueryResultRow } from 'pg';
import type { InspectionClient } from './inspect.js';
import { safeFailure, type FailureStep } from '../diagnostics.js';

interface CheckClient extends InspectionClient {
  on(event: 'error', listener: (error: unknown) => void): unknown;
  release(destroy?: boolean): void;
}

export interface CheckPool {
  on(event: 'error', listener: (error: unknown) => void): unknown;
  connect(): Promise<CheckClient>;
  end(): Promise<void>;
}

// No app/config loading or connection creation here. The CLI supplies one dedicated pool.
export async function runReadOnlyCheck<Report extends { problems: readonly string[] }>(
  pool: CheckPool,
  inspect: (client: InspectionClient) => Promise<Report>,
  onFailure: (failure: ReturnType<typeof safeFailure>) => void,
) {
  let client: CheckClient | undefined;
  let report: Report | undefined;
  let failed = false;
  let broken = false;
  let step: FailureStep = 'db.connect';
  const stopped = new Error('DB check stopped');
  let stop!: () => void;
  // Resolve (never reject) from the event handler: no unhandled rejection if idle.
  const interrupted = new Promise<void>(resolve => { stop = resolve; });
  const record = (error: unknown) => {
    failed = true;
    // Event handlers must not throw, including if stderr/reporting fails.
    try { onFailure(safeFailure(error, step)); } catch { /* failure status remains set */ }
  };
  const onError = (error: unknown) => {
    if (broken) return;
    broken = true;
    stop();
    record(error);
  };
  const query: InspectionClient['query'] = async <Row extends QueryResultRow>(text: string, values?: unknown[]) => {
    if (broken) throw stopped;
    const pending = Promise.resolve().then(() => {
      if (broken) throw stopped;
      return client!.query<Row>(text, values);
    });
    // Race observes late query rejections too. No new SQL is sent after an error event.
    return Promise.race([pending, interrupted.then(() => { throw stopped; })]);
  };
  try {
    pool.on('error', onError);
    client = await pool.connect();
    client.on('error', onError); // Before BEGIN or any other query.
    step = 'db.inspect';
    await query('BEGIN READ ONLY');
    report = await inspect({ query });
    if (broken) throw stopped;
  } catch (error) {
    if (error !== stopped) record(error);
  } finally {
    if (client) {
      if (!broken) {
        step = 'db.rollback';
        try { await query('ROLLBACK'); }
        catch (error) {
          broken = true;
          if (error !== stopped) record(error);
        }
      }
      step = 'db.release';
      // Even a query rejection without a socket event must not recycle this client.
      try { client.release(broken || failed); }
      catch (error) { record(error); }
    }
    step = 'db.end';
    try { await pool.end(); }
    catch (error) { record(error); }
    // Retain the safe listeners through/after teardown to absorb late socket errors.
    // This pool/client is dedicated to this one run; it is never used again.
  }
  return { ok: !failed && report !== undefined && report.problems.length === 0,
    report: failed ? undefined : report };
}

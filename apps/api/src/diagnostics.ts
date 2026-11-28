// Never forward messages, stacks, queries, parameters or arbitrary error properties.
const codes = new Set([
  '08000', '08001', '08003', '08004', '08006', '08007', '08P01',
  '28000', '28P01', '42501', '42P01', '42703', '42704', '42P10',
  '23502', '23503', '23505', '23514', '40001', '40P01', '57014',
  '53300', '53400', '55P03', '57P01', '57P02', '57P03', '3D000', '3F000',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
  'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'ERR_TLS_CERT_ALTNAME_INVALID',
  'CERT_HAS_EXPIRED', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

export type FailureStep = 'login.transaction' | 'login.lock_attempt' | 'login.find_user'
  | 'login.verify_password' | 'login.save_attempt' | 'login.save_user'
  | 'login.issue_tokens' | 'login.insert_refresh' | 'cleanup.delete_attempts'
  | 'email_verification.issue'
  | 'email_verification.verify'
  | 'health.database'
  | 'db.connect' | 'db.inspect' | 'db.rollback' | 'db.release' | 'db.end' | 'request';

class OperationFailure extends Error {
  constructor(readonly step: FailureStep, cause: unknown) {
    super('Operation failed', { cause });
  }
}

export async function atStep<T>(step: FailureStep, work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (error) {
    if (error instanceof OperationFailure) throw error;
    throw new OperationFailure(step, error);
  }
}

export function safeFailure(error: unknown, fallback: FailureStep = 'request') {
  const step = error instanceof OperationFailure ? error.step : fallback;
  const seen = new Set<unknown>();
  let current = error;
  let code = 'UNKNOWN';
  // Drizzle wraps pg errors in cause. Bound traversal and handle circular causes.
  for (let depth = 0; depth < 8 && current && typeof current === 'object'; depth++) {
    if (seen.has(current)) break;
    seen.add(current);
    try {
      const item = current as { code?: unknown; cause?: unknown };
      if (typeof item.code === 'string' && codes.has(item.code)) { code = item.code; break; }
      current = item.cause;
    } catch { break; }
  }
  return { step, code };
}

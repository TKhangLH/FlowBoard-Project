/** Jitter is included within the upper bound, rather than added beyond maxDelay. */
export function retryDelay(attempt: number, baseMs: number, maxMs: number, random = Math.random) {
  const exponential = Math.min(maxMs, baseMs * 2 ** Math.min(30, Math.max(0, attempt - 1)));
  return Math.min(maxMs, Math.round(exponential * (1 + Math.max(0, Math.min(1, random())) * 0.25)));
}
export function classifySmtpError(error: unknown): { code: string; retryable: boolean } {
  const e = error && typeof error === 'object' ? error as { responseCode?: unknown; code?: unknown } : {};
  // Nodemailer replaces system codes with transport codes and preserves originalCode.
  // Wrappers may also retain a cause; bound traversal and handle circular chains.
  const codes = new Set<string>();
  const seen = new Set<object>();
  let current = error;
  for (let depth = 0; depth < 8 && current && typeof current === 'object'; depth++) {
    if (seen.has(current)) break;
    seen.add(current);
    const cause = current as { code?: unknown; originalCode?: unknown; cause?: unknown };
    if (typeof cause.code === 'string') codes.add(cause.code);
    if (typeof cause.originalCode === 'string') codes.add(cause.originalCode);
    current = cause.cause;
  }
  // A socket wrapper must not turn a certificate/configuration failure into a retry.
  if (['CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'CERT_REVOKED', 'CERT_SIGNATURE_FAILURE',
    'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT',
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'INVALID_CA',
    'CERT_UNTRUSTED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED',
    'ERR_SSL_WRONG_VERSION_NUMBER', 'ERR_SSL_UNSUPPORTED_PROTOCOL'].some(code => codes.has(code)))
    return { code: 'SMTP_TLS_PERMANENT', retryable: false };
  if (typeof e.responseCode === 'number' && e.responseCode >= 500) return { code: 'SMTP_PERMANENT', retryable: false };
  if (typeof e.responseCode === 'number' && e.responseCode >= 400 && e.responseCode < 500)
    return { code: 'SMTP_TEMPORARY', retryable: true };
  if (e.code === 'EAUTH') return { code: 'SMTP_AUTH', retryable: false };
  if (e.code === 'EENVELOPE' || e.code === 'EMESSAGE') return { code: 'SMTP_INVALID_MESSAGE', retryable: false };
  const transient = ['ETIMEDOUT', 'ECONNECTION', 'ECONNRESET', 'ECONNREFUSED',
    'EAI_AGAIN', 'ENOTFOUND', 'ESOCKET', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH'];
  if ((typeof e.code === 'string' && transient.includes(e.code))
    || (e.code === 'EDNS' && transient.some(code => codes.has(code))))
    return { code: 'SMTP_UNAVAILABLE', retryable: true };
  // Unknown failures are bounded as well; never persist arbitrary provider properties.
  return { code: 'SMTP_UNKNOWN', retryable: false };
}

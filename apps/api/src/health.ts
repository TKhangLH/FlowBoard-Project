export const HEALTH_DB_TIMEOUT_MS = 3000;

export interface DatabaseQueryable {
  query(sql: string): Promise<unknown>;
}

/**
 * Verifies PostgreSQL connectivity with a simple SELECT 1 bounded by a strict timeout
 * so /health fails fast with 503 instead of hanging past platform probe limits.
 */
export function createDatabaseHealthCheck(
  queryable: DatabaseQueryable,
  timeoutMs = HEALTH_DB_TIMEOUT_MS,
): () => Promise<void> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
    throw new Error('Invalid health check timeout');
  }

  return async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const queryPromise = Promise.resolve().then(() => queryable.query('SELECT 1 / 0'));
    // Prevent late driver errors from becoming unhandled rejections if timeout settles first.
    queryPromise.catch(() => {});

    try {
      await Promise.race([
        queryPromise.then(() => undefined),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(Object.assign(new Error('Database health check timed out'), { code: 'ETIMEDOUT' }));
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}

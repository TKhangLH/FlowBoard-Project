export function requireIsolatedDatabase(env: NodeJS.ProcessEnv, purpose: 'local' | 'test') {
  const raw = purpose === 'test' ? env.AUTH_TEST_DATABASE_URL : env.DATABASE_URL;
  if (!raw || env.NODE_ENV !== (purpose === 'test' ? 'test' : 'development') || env.AUTH_ALLOW_LOCAL_DATABASE !== 'true') {
    throw new Error('Explicit isolated database configuration and opt-in required (values withheld)');
  }
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('Invalid isolated database configuration'); }
  if (url.search || url.hash || !['postgres:', 'postgresql:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !/^\/flowboard_(local|test)(_[a-z0-9_]+)?$/.test(url.pathname)
    || (purpose === 'test' && !url.pathname.startsWith('/flowboard_test'))
    || (purpose === 'local' && !url.pathname.startsWith('/flowboard_local'))) {
    throw new Error('Only explicitly named loopback FlowBoard local/test databases are allowed');
  }
  return raw;
}

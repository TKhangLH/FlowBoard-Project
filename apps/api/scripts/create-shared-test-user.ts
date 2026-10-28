import { createSharedTestUser } from './lib/shared-test-user.js';
import { safeFailure } from '../src/diagnostics.js';

createSharedTestUser(process.env).then(result => {
  const output = JSON.stringify({ status: result.ok ? 'success' : 'failure', code: result.code });
  if (result.ok) console.log(output);
  else { console.error(output); process.exitCode = 1; }
}).catch(error => {
  console.error(JSON.stringify({ status: 'failure', code: safeFailure(error).code }));
  process.exitCode = 1;
});

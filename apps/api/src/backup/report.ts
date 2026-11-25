import { appendFile } from 'node:fs/promises';
import { BackupError } from './core.js';
export async function report(message: string, env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch) {
  // Callers supply generated status codes/counts only, never raw exception text.
  console.log(message);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${message}\n`);
  if (message.startsWith('FAILED') && env.BACKUP_ALERT_WEBHOOK) {
    try {
      const url = new URL(env.BACKUP_ALERT_WEBHOOK);
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error();
      const response = await fetcher(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: message }) });
      if (!response.ok) throw new Error();
    } catch { throw new BackupError('NOTIFY_FAILED'); }
  }
}

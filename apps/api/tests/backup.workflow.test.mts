import { expect, it } from 'vitest';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from '../src/backup/core.js';

const script = new URL('../../../.github/scripts/backup-workflow.mjs', import.meta.url);
// Variable URL keeps this dependency-free Actions script outside the API TS build.
const load = () => import(script.href);
const base = () => ({ GITHUB_EVENT_NAME: 'workflow_dispatch', BACKUP_INPUT_ENVIRONMENT: 'staging',
  BACKUP_STAGING_ENABLED: 'true', BACKUP_PRODUCTION_ENABLED: 'false', GITHUB_REF: 'refs/heads/main',
  BACKUP_DEFAULT_BRANCH: 'main' });

it('permits manual Staging independently, blocks scheduled Production and both OFF', async () => {
  const { selectBackup } = await load();
  expect(selectBackup(base())).toEqual({ environment: 'staging', enabled: true });
  expect(selectBackup({ ...base(), GITHUB_EVENT_NAME: 'schedule', BACKUP_INPUT_ENVIRONMENT: '' }))
    .toEqual({ environment: 'prod', enabled: false });
  expect(selectBackup({ ...base(), BACKUP_STAGING_ENABLED: 'false' }).enabled).toBe(false);
  expect(selectBackup({ ...base(), BACKUP_STAGING_ENABLED: 'false', GITHUB_EVENT_NAME: 'schedule' }).enabled).toBe(false);
  expect(selectBackup({ ...base(), BACKUP_PRODUCTION_ENABLED: undefined, GITHUB_EVENT_NAME: 'schedule' }).enabled).toBe(false);
});
it.each([
  { BACKUP_STAGING_ENABLED: 'ON' }, { BACKUP_PRODUCTION_ENABLED: 'yes' }, { BACKUP_INPUT_ENVIRONMENT: '' },
  { BACKUP_INPUT_ENVIRONMENT: 'production' }, { GITHUB_EVENT_NAME: 'push' },
  { GITHUB_REF: 'refs/heads/experiment' }, { BACKUP_DEFAULT_BRANCH: '' },
])('rejects unsafe selection %j', async changes => {
  const { selectBackup } = await load();
  expect(() => selectBackup({ ...base(), ...changes })).toThrow();
});
it('fails closed on missing Staging credentials without consulting Production configuration', () => {
  const env = { BACKUP_ENVIRONMENT: 'staging', BACKUP_DB_URL: '', BACKUP_STORAGE_TOKEN: '',
    BACKUP_STORAGE_ENDPOINT: 'https://example.invalid', BACKUP_STORAGE_BUCKET: 'backups',
    ATTACHMENT_BUCKET: 'attachments', BACKUP_STORAGE_PREFIX: 'db', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1',
    PRODUCTION_DB_URL: 'postgresql://synthetic@localhost/production', PRODUCTION_STORAGE_TOKEN: 'synthetic' };
  expect(() => config(env)).toThrow('CONFIGURATION');
  expect(() => config({ ...env, BACKUP_DB_URL: 'postgresql://synthetic@localhost/staging' })).toThrow('CONFIGURATION');
});

const alertEnv = (step: string) => ({ BACKUP_ENVIRONMENT: 'staging', GITHUB_WORKFLOW: 'PostgreSQL private backup',
  GITHUB_JOB: 'backup', GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'synthetic/flowboard',
  GITHUB_RUN_ID: '182', BACKUP_ALERT_WEBHOOK: 'https://example.invalid/synthetic-secret',
  BACKUP_STEP_OUTCOMES: JSON.stringify(Object.fromEntries(Object.entries({ dependencies: 'success', build: 'success', postgres: 'success', [step]: 'failure', runner: 'skipped' })
    .map(([id, outcome]) => [id, { outcome, conclusion: outcome }]))),
  BACKUP_DB_URL: 'synthetic-db-secret', BACKUP_STORAGE_TOKEN: 'synthetic-storage-secret' });

it.each(['dependencies', 'build', 'postgres'])('delivers one %s failure to a real local HTTP receiver', async step => {
  const { notifyPreparationFailure } = await load();
  const bodies: string[] = [];
  const server = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    bodies.push(body); res.writeHead(204); res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('receiver unavailable');
  try {
    const transport: typeof fetch = (_url, options) => fetch(`http://127.0.0.1:${address.port}`, options);
    expect(await notifyPreparationFailure(alertEnv(step), transport)).toBe('sent');
    expect(bodies).toHaveLength(1);
    const payload = JSON.parse(bodies[0]);
    expect(payload).toMatchObject({ status: 'FAILED', environment: 'staging', workflow: 'PostgreSQL private backup',
      job: 'backup', failedStep: step, runUrl: 'https://github.com/synthetic/flowboard/actions/runs/182' });
    expect(Number.isFinite(Date.parse(payload.occurredAt))).toBe(true);
    expect(payload.text).toContain('FAILED');
    expect(bodies[0]).not.toContain('synthetic-secret');
    expect(bodies[0]).not.toContain('synthetic-db-secret');
    expect(bodies[0]).not.toContain('synthetic-storage-secret');
  } finally { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); }
});
it('skips success and runner failure to preserve CLI notification ownership', async () => {
  const { notifyPreparationFailure } = await load();
  const noSend = async () => { throw new Error('must not send'); };
  for (const outcomes of [{ runner: 'failure' }, { dependencies: 'success', runner: 'success' }]) {
    const steps = Object.fromEntries(Object.entries(outcomes).map(([id, outcome]) => [id, { outcome, conclusion: outcome }]));
    expect(await notifyPreparationFailure({ ...alertEnv('build'), BACKUP_STEP_OUTCOMES: JSON.stringify(steps) }, noSend)).toBe('skipped');
  }
});
it('reports missing channel and HTTP failures without exposing credentials', async () => {
  const { notifyPreparationFailure } = await load();
  await expect(notifyPreparationFailure({ ...alertEnv('build'), BACKUP_ALERT_WEBHOOK: '' })).rejects.toThrow('NOTIFY_CONFIGURATION');
  await expect(notifyPreparationFailure(alertEnv('build'), async () => new Response(null, { status: 500 }))).rejects.toThrow('NOTIFY_FAILED');
  await expect(notifyPreparationFailure(alertEnv('build'), async () => { throw new Error('synthetic-secret'); })).rejects.toThrow(/^NOTIFY_FAILED$/);
});
it('aborts a receiver timeout without retrying', async () => {
  const { notifyPreparationFailure } = await load();
  let requests = 0;
  await expect(notifyPreparationFailure(alertEnv('build'), async (_url: unknown, options: RequestInit) => {
    requests++;
    return new Promise((_resolve, reject) => options.signal!.addEventListener('abort', () => reject(new Error('timeout')), { once: true }));
  }, 20)).rejects.toThrow('NOTIFY_FAILED');
  expect(requests).toBe(1);
});
it('exits nonzero on notification failure, preserving original job failure', async () => {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) env[key] = process.env[key];
  await expect(promisify(execFile)(process.execPath, [fileURLToPath(script), 'notify'], {
    env: { ...env, ...alertEnv('postgres'), BACKUP_ALERT_WEBHOOK: '' }, windowsHide: true,
  })).rejects.toMatchObject({ code: 1, stderr: 'FAILED WORKFLOW NOTIFY_CONFIGURATION\n' });
});
it('wires independent flags, environment isolation, monitored setup and failure-only alert without continue-on-error', async () => {
  const yaml = await readFile(new URL('../../../.github/workflows/database-backup.yml', import.meta.url), 'utf8');
  expect(yaml).toContain('vars.BACKUP_STAGING_ENABLED');
  expect(yaml).toContain('vars.BACKUP_PRODUCTION_ENABLED');
  expect(yaml).not.toContain('vars.BACKUP_ENABLED');
  expect(yaml).not.toContain("inputs.environment || 'prod'");
  expect(yaml).toContain('environment: ${{ needs.select.outputs.environment }}');
  expect(yaml).toContain("needs.select.outputs.enabled == 'true'");
  expect(yaml).toContain('if: failure()');
  for (const id of ['dependencies', 'build', 'postgres', 'runner']) expect(yaml).toContain(`id: ${id}`);
  expect(yaml).toContain('toJSON(steps)');
  expect(yaml).not.toContain('continue-on-error:');
  expect(yaml).toContain('node .github/scripts/backup-workflow.mjs notify');
  expect(yaml).toContain('secrets.BACKUP_DB_URL');
  expect(yaml).not.toContain('secrets.PRODUCTION');
});

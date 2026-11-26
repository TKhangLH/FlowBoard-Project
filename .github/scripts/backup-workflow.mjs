// Runs on the hosted runner's Node, even when pnpm install/build/PG setup failed.
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function selectBackup(env) {
  const flag = name => {
    const value = env[name] || 'false';
    if (!['true', 'false'].includes(value)) throw new Error('ENABLE_CONFIGURATION');
    return value === 'true';
  };
  const staging = flag('BACKUP_STAGING_ENABLED');
  const production = flag('BACKUP_PRODUCTION_ENABLED');
  if (!env.BACKUP_DEFAULT_BRANCH || env.GITHUB_REF !== `refs/heads/${env.BACKUP_DEFAULT_BRANCH}`) {
    throw new Error('DEFAULT_BRANCH_REQUIRED');
  }
  let environment;
  if (env.GITHUB_EVENT_NAME === 'schedule') environment = 'prod';
  else if (env.GITHUB_EVENT_NAME === 'workflow_dispatch' && ['staging', 'prod'].includes(env.BACKUP_INPUT_ENVIRONMENT)) {
    environment = env.BACKUP_INPUT_ENVIRONMENT;
  } else throw new Error('ENVIRONMENT_CONFIGURATION');
  return { environment, enabled: environment === 'staging' ? staging : production };
}

export async function notifyPreparationFailure(env, fetcher = fetch, timeout = 10000) {
  const steps = JSON.parse(env.BACKUP_STEP_OUTCOMES || '{}');
  const outcome = id => steps[id]?.outcome;
  // The CLI owns runner failures. Do not send a second notification on its behalf.
  const failedStep = ['checkout', 'pnpm', 'node', 'dependencies', 'build', 'postgres']
    .find(id => outcome(id) === 'failure');
  if (!failedStep || outcome('runner') === 'failure') return 'skipped';
  let url;
  try {
    url = new URL(env.BACKUP_ALERT_WEBHOOK);
    if (url.protocol !== 'https:' || url.username || url.password
      || !['staging', 'prod'].includes(env.BACKUP_ENVIRONMENT)) throw new Error();
  } catch { throw new Error('NOTIFY_CONFIGURATION'); }
  const payload = {
    status: 'FAILED', environment: env.BACKUP_ENVIRONMENT, workflow: env.GITHUB_WORKFLOW,
    job: env.GITHUB_JOB, failedStep, occurredAt: new Date().toISOString(),
    runUrl: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`,
  };
  payload.text = `FAILED ${payload.environment} workflow=${payload.workflow} job=${payload.job} step=${failedStep} at=${payload.occurredAt} ${payload.runUrl}`;
  try {
    const response = await fetcher(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    if (!response.ok) throw new Error();
  } catch { throw new Error('NOTIFY_FAILED'); }
  return 'sent';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'select') {
      const result = selectBackup(process.env);
      await appendFile(process.env.GITHUB_OUTPUT, `environment=${result.environment}\nenabled=${result.enabled}\n`);
      console.log(`Backup selection environment=${result.environment} enabled=${result.enabled}`);
    } else if (process.argv[2] === 'notify') {
      const result = await notifyPreparationFailure(process.env);
      const message = `Backup preparation notification: ${result}`;
      console.log(message);
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`);
    } else throw new Error('COMMAND_CONFIGURATION');
  } catch (error) {
    // Never print raw fetch exceptions, credentials or webhook URLs.
    const allowed = ['NOTIFY_FAILED', 'NOTIFY_CONFIGURATION', 'ENABLE_CONFIGURATION', 'DEFAULT_BRANCH_REQUIRED', 'ENVIRONMENT_CONFIGURATION', 'COMMAND_CONFIGURATION'];
    const message = `FAILED WORKFLOW ${allowed.includes(error?.message) ? error.message : 'INTERNAL'}`;
    console.error(message);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${message}\n`).catch(() => {});
    process.exitCode = 1;
  }
}

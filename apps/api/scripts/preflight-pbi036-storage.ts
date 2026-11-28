import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { preflightEnvironment, storagePreflight, preflightChildReport } from '../src/restore/storage-preflight.js';
const exec = promisify(execFile);

async function main() {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--check-config', '--read-storage', '--isolated-child'].includes(arg))
    || (args.includes('--check-config') && args.includes('--read-storage'))) {
    console.log(JSON.stringify({ status: 'BLOCKED', code: 'CONFIGURATION' })); process.exitCode = 1; return;
  }
  const read = args.includes('--read-storage');
  if (!args.includes('--isolated-child')) {
    try {
      const result = await exec(process.execPath, [process.argv[1], '--isolated-child', read ? '--read-storage' : '--check-config'],
        { env: preflightEnvironment(process.env), windowsHide: true, timeout: 600000, maxBuffer: 8192 });
      const report = preflightChildReport(result.stdout);
      console.log(JSON.stringify(report));
      if (!['PASS', 'READY_FOR_REAL_STORAGE_PREFLIGHT'].includes(report.status)) process.exitCode = 1;
    } catch (error) {
      console.log(JSON.stringify(preflightChildReport((error as { stdout?: string }).stdout ?? ''))); process.exitCode = 1;
    }
    return;
  }
  // No application bootstrap, dotenv, database client, API smoke or Restore runner.
  const report = await storagePreflight(preflightEnvironment(process.env), { read });
  console.log(JSON.stringify(report));
  if (!['PASS', 'READY_FOR_REAL_STORAGE_PREFLIGHT'].includes(report.status)) process.exitCode = 1;
}

main().catch(() => { console.log(JSON.stringify({ status: 'FAIL', code: 'INTERNAL' })); process.exitCode = 1; });

import { config as loadEnv } from 'dotenv';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runEmailDiagnostics } from './email-config-diagnostics.js';

// Importing this module in a test must not read any configuration files.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = runEmailDiagnostics(process.env, process.cwd(), loadEnv,
    (line) => { process.stdout.write(`${line}\n`); });
}

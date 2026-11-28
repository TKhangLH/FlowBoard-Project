import { BackupError } from '../backup/core.js';

export const supportedExtensions = ['pg_stat_statements', 'pgcrypto', 'supabase_vault', 'unaccent', 'uuid-ossp'] as const;
type SupportedExtension = typeof supportedExtensions[number];

export function isSupportedExtension(value: unknown): value is SupportedExtension {
  return supportedExtensions.some(name => name === value);
}

export class UnsupportedArchiveExtensions extends BackupError {
  readonly unsupportedExtensions: SupportedExtension[] = [];
  readonly hasUnrecognizedExtensions = true;

  constructor() {
    super('EXTENSION_UNSUPPORTED');
  }
}

export function archiveExtensions(toc: string) {
  const extensions = new Set<SupportedExtension>();
  for (const line of toc.split('\n')) {
    if (!/^\d+;\s+\d+\s+\d+\s+EXTENSION(?:\s|$)/.test(line)) continue;
    const name = /^\d+;\s+\d+\s+\d+\s+EXTENSION\s+-\s+(\S+)/.exec(line)?.[1];
    if (name === 'plpgsql') continue;
    if (!isSupportedExtension(name)) throw new UnsupportedArchiveExtensions();
    extensions.add(name);
  }
  return [...extensions];
}

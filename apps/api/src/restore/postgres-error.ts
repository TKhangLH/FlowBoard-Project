import { BackupError } from '../backup/core.js';
import { isSupabaseRole } from './disposable-roles.js';

const categories = [
  ['MISSING_ROLE', /^role ".+" does not exist$/],
  ['MISSING_EXTENSION', /^extension ".+" (?:is not available|does not exist|has no installation script)/],
  ['MISSING_OBJECT', /^(?:schema|relation|table|function|type|operator|column|collation|language)\b.+ does not exist$/],
  ['EXISTING_OBJECT', /^(?:schema|relation|table|function|type|extension|role|policy|constraint)\b.+ already exists$/],
  ['PERMISSION_DENIED', /^(?:permission denied\b|must be (?:owner|superuser)\b)/],
  ['CONSTRAINT_VIOLATION', /^(?:duplicate key value violates unique constraint|.+violates (?:foreign key|check|not-null|exclusion) constraint)\b/],
  ['INVALID_INPUT', /^(?:invalid input syntax\b|invalid byte sequence\b|value too long\b|syntax error\b)/],
  ['STATEMENT_TIMEOUT', /^canceling statement due to (?:statement|lock) timeout$/],
  ['POSTGRES_CONNECTION', /^(?:connection to server\b|could not connect to server\b|server closed the connection\b)/],
] as const;
type ErrorCategory = typeof categories[number][0] | 'UNKNOWN';

export function isPostgresErrorCategory(value: unknown): value is ErrorCategory {
  return value === 'UNKNOWN' || categories.some(([category]) => category === value);
}

export class PostgresCommandError extends BackupError {
  readonly postgresError: ErrorCategory;
  readonly missingRole?: ReturnType<typeof findPublicRole>;

  constructor(error: unknown) {
    super('RESTORE_COMMAND_FAILED');
    const stderr = error && typeof error === 'object' && 'stderr' in error ? error.stderr : undefined;
    // Only the first pg_restore error header is eligible. SQL, DETAIL and CONTEXT
    // may contain archive data. Only fixed categories and public role names are retained.
    const header = typeof stderr === 'string' ? /^pg_restore: error: ([^\r\n]*)/m.exec(stderr)?.[1] : undefined;
    const primary = header?.replace(/^(?:could not execute query: |COPY failed for table ".+": )?(?:ERROR|FATAL):\s*/, '');
    this.postgresError = primary === undefined ? 'UNKNOWN'
      : categories.find(([, pattern]) => pattern.test(primary))?.[0] ?? 'UNKNOWN';
    if (this.postgresError === 'MISSING_ROLE') this.missingRole = findPublicRole(primary);
  }
}

function findPublicRole(primary: string | undefined) {
  const role = primary && /^role "([^"]+)" does not exist$/.exec(primary)?.[1];
  return isSupabaseRole(role) ? role : undefined;
}

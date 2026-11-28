import { BackupError } from '../backup/core.js';

// Public Supabase role names only. Custom identifiers never leave PostgreSQL stderr.
export const supabaseRoles = [
  'anon', 'authenticated', 'authenticator', 'service_role', 'postgres', 'supabase_admin',
  'supabase_auth_admin', 'supabase_storage_admin', 'supabase_etl_admin', 'dashboard_user',
] as const;
type SupabaseRole = typeof supabaseRoles[number];

export function isSupabaseRole(value: unknown): value is SupabaseRole {
  return supabaseRoles.some(role => role === value);
}

export function approvedNoLoginRoles(env: NodeJS.ProcessEnv): SupabaseRole[] {
  const value = env.PBI036_APPROVED_NOLOGIN_ROLES;
  const roles = value === undefined ? [] : value.split(',');
  if (!roles.every(isSupabaseRole) || new Set(roles).size !== roles.length) {
    throw new BackupError('APPROVED_NOLOGIN_ROLE_INVALID');
  }
  return roles;
}

export function createNoLoginRoleSql(role: SupabaseRole) {
  return `CREATE ROLE "${role}" NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`;
}

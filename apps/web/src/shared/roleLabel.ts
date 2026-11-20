/** Canonical visible labels for roles returned by the API. */
export function formatRoleLabel(role: string): string {
  switch (role.trim().toUpperCase()) {
    case 'OWNER': return 'Owner'
    case 'ADMIN': return 'Admin'
    case 'MEMBER': return 'Member'
    case 'OBSERVER': return 'Observer'
    default: return role
  }
}

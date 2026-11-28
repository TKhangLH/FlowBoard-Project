export function syntheticStorageToken(claims: { role?: string; sub?: string } = {}) {
  const payload = { role: 'authenticated', sub: '00000000-0000-4000-8000-000000000001', ...claims };
  return `synthetic.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;
}

export const syntheticStorageCredentials = {
  PBI036_STORAGE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_pbi036',
  PBI036_STORAGE_ACCESS_TOKEN: syntheticStorageToken(),
};

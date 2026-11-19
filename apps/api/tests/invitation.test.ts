import { describe, expect, it } from 'vitest';
import { emailInviteSchema, linkInviteSchema, tokenHash, newToken, validInvitation } from '../src/invitations/schema.js';

describe('PBI-045 invitation validation and secrets', () => {
  it('normalizes and deduplicates without collapsing plus tags', () => {
    expect(emailInviteSchema('board').parse({ emails: [' A@example.invalid ', 'a@example.invalid', 'a+x@example.invalid'], role: 'Member' }).emails)
      .toEqual(['a@example.invalid', 'a+x@example.invalid']);
  });
  it.each([[], ['bad'], Array(51).fill('a@example.invalid')])('rejects invalid batch %j', emails => {
    expect(emailInviteSchema('board').safeParse({ emails, role: 'Member' }).success).toBe(false);
  });
  it('respects the existing role models and disallows privilege escalation', () => {
    for (const role of ['Admin', 'OWNER', 'ADMIN', 'MEMBER']) expect(linkInviteSchema('board').safeParse({ role }).success).toBe(false);
    expect(linkInviteSchema('workspace').safeParse({ role: 'MEMBER' }).success).toBe(true);
    for (const role of ['Member', 'Observer', 'OWNER', 'ADMIN']) expect(linkInviteSchema('workspace').safeParse({ role }).success).toBe(false);
    expect(linkInviteSchema('board').safeParse({ role: 'Observer', token: 'injected' }).success).toBe(false);
  });
  it('issues independent 256-bit tokens and hashes for persistence', () => {
    const a = newToken(); const b = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(a).not.toBe(b);
    expect(tokenHash(a)).toMatch(/^[a-f0-9]{64}$/); expect(tokenHash(a)).not.toBe(a);
  });
  it('expires at the exact boundary and rejects terminal states', () => {
    const now = new Date();
    expect(validInvitation({ status: 'pending', expiresAt: now }, now)).toBe(false);
    for (const status of ['accepted', 'revoked']) expect(validInvitation({ status, expiresAt: new Date(+now + 1) }, now)).toBe(false);
    expect(validInvitation({ status: 'pending', expiresAt: new Date(+now + 1) }, now)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { resolveMentions, escapeCommentHtml, notificationRecipients } from '../src/comments/mention.js';

const member = { id: '00000000-0000-4000-8000-000000000001', fullName: 'Trần Thị B' };
describe('PBI-049 mention resolution', () => {
  it('resolves Vietnamese names and preserves every occurrence', () => {
    const result = resolveMentions('Chào @Trần Thị B, @Trần Thị B!', [member]);
    expect(result).toEqual([
      { userId: member.id, displayName: member.fullName, start: 5, end: 16, isActive: true },
      { userId: member.id, displayName: member.fullName, start: 18, end: 29, isActive: true },
    ]);
    expect(notificationRecipients(result, 'actor')).toEqual([member.id]);
    expect(notificationRecipients(result, member.id)).toEqual([]);
  });
  it('does not resolve email fragments or partial names', () => {
    expect(resolveMentions('mail@Trần Thị B @Trần Thị Bình', [member])).toEqual([]);
  });
  it('requires explicit identity when names collide', () => {
    const members = [member, { ...member, id: '00000000-0000-4000-8000-000000000002' }];
    expect(resolveMentions('@Trần Thị B', members)).toEqual([]);
    expect(resolveMentions('@Trần Thị B', members, [{ userId: member.id, start: 0, end: 11 }])[0].userId).toBe(member.id);
  });
  it('keeps unavailable selections as inactive text without leaking user identity', () => {
    expect(resolveMentions('@Người đã rời', [], [{ userId: member.id, start: 0, end: 13 }])).toEqual([
      { userId: null, displayName: 'Người đã rời', start: 0, end: 13, isActive: false },
    ]);
  });
  it('rejects invalid, overlapping or spoofed active selections', () => {
    for (const spans of [
      [{ userId: member.id, start: 0, end: 9 }],
      [{ userId: member.id, start: -1, end: 10 }],
      [{ userId: member.id, start: 0, end: 10 }, { userId: member.id, start: 0, end: 10 }],
    ]) expect(() => resolveMentions('@Trần Thị B', [member], spans)).toThrow();
  });
  it('allows explicitly clearing all mentions on edit', () => {
    expect(resolveMentions('@Trần Thị B', [member], [])).toEqual([]);
  });
  it('prefers the longest matching name and counts UTF-16 positions', () => {
    const result = resolveMentions('😀 @Trần Thị B!', [member, { id: 'other', fullName: 'Trần' }]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ userId: member.id, start: 3, end: 14 });
  });
  it('escapes script, attributes and HTML entities as inert HTML', () => {
    expect(escapeCommentHtml(`<script>alert('XSS');</script> & "`))
      .toBe('&lt;script&gt;alert(&#39;XSS&#39;);&lt;/script&gt; &amp; &quot;');
  });
});

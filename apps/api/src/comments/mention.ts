import { CommentError } from './comment.contracts.js';

export interface MentionSelection { userId: string | null; start: number; end: number }
export interface MentionDto extends MentionSelection { displayName: string; isActive: boolean }
export interface MentionMember { id: string; fullName: string }

const invalid = (): never => { throw new CommentError(400, 'VALIDATION_ERROR', 'Vị trí hoặc thành viên mention không hợp lệ.'); };
const word = (text: string) => /[\p{L}\p{N}_]/u.test(text);

/** Offsets use JavaScript UTF-16 code units, end exclusive, including @. */
export function resolveMentions(content: string, members: MentionMember[], selections?: MentionSelection[]): MentionDto[] {
  if (selections !== undefined) {
    let previousEnd = -1;
    return [...selections].sort((a, b) => a.start - b.start).map(selection => {
      const { start, end, userId } = selection;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > content.length
        || end <= start + 1 || start < previousEnd || content[start] !== '@') invalid();
      previousEnd = end;
      const displayName = content.slice(start + 1, end);
      if (!displayName.trim() || /[<>\r\n]/u.test(displayName)) invalid();
      const member = members.find(candidate => candidate.id === userId);
      if (member && member.fullName !== displayName) invalid();
      return { userId: member?.id ?? null, displayName, start, end, isActive: !!member };
    });
  }
  const nameCounts = new Map<string, number>();
  for (const member of members) nameCounts.set(member.fullName, (nameCounts.get(member.fullName) ?? 0) + 1);
  const unique = members.filter(member => member.fullName && nameCounts.get(member.fullName) === 1)
    .sort((a, b) => b.fullName.length - a.fullName.length);
  const mentions: MentionDto[] = [];
  for (let start = 0; start < content.length; start++) {
    if (content[start] !== '@' || (start > 0 && word(content[start - 1]))) continue;
    const member = unique.find(candidate => content.startsWith(candidate.fullName, start + 1)
      && !word(content[start + 1 + candidate.fullName.length] ?? ''));
    if (!member) continue;
    const end = start + 1 + member.fullName.length;
    mentions.push({ userId: member.id, displayName: member.fullName, start, end, isActive: true });
    start = end - 1;
  }
  return mentions;
}

/** PBI-050 uses this policy to target active mentioned members other than the actor. */
export function notificationRecipients(mentions: MentionDto[], actorId: string): string[] {
  return [...new Set(mentions.filter(mention => mention.isActive && mention.userId && mention.userId !== actorId)
    .map(mention => mention.userId!))];
}

export function escapeCommentHtml(content: string): string {
  return content.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

import type { CommentMention, MentionSelection } from './comment'

export interface MentionDraft {
  content: string
  mentions: CommentMention[]
}

export const emptyMentionDraft = (): MentionDraft => ({ content: '', mentions: [] })

export interface MentionEditRange {
  start: number
  end: number
  inputType?: string
}

// Use the actual selection/replacement when available, including repeated text.
export function changeMentionDraft(draft: MentionDraft, content: string, range?: MentionEditRange): MentionDraft {
  const before = draft.content
  const delta = content.length - before.length
  // A collapsed beforeinput selection identifies the caret, not the deleted word.
  // The resulting length gives the exact extent for backward/forward deletion.
  if (range && range.start === range.end && delta < 0) {
    if (range.inputType?.endsWith('Backward')) range = { ...range, start: range.start + delta }
    else if (range.inputType?.endsWith('Forward')) range = { ...range, end: range.end - delta }
  }
  let start = 0
  while (start < before.length && start < content.length && before[start] === content[start]) start++
  let end = before.length
  let nextEnd = content.length
  while (end > start && nextEnd > start && before[end - 1] === content[nextEnd - 1]) { end--; nextEnd-- }
  if (range && before.slice(0, range.start) === content.slice(0, range.start)
    && content.endsWith(before.slice(range.end))
    && content.length >= range.start + before.length - range.end) {
    start = range.start
    end = range.end
  }
  const mentions = draft.mentions.flatMap(mention => {
    if (mention.end <= start) return [mention]
    if (mention.start >= end) return [{ ...mention, start: mention.start + delta, end: mention.end + delta }]
    return []
  })
  return { content, mentions }
}

export function trimMentionDraft(draft: { content: string; mentions: MentionSelection[] }) {
  const leading = draft.content.length - draft.content.trimStart().length
  return {
    content: draft.content.trim(),
    mentions: draft.mentions.map(({ userId, start, end }) => ({ userId, start: start - leading, end: end - leading })),
  }
}

export function mentionQuery(draft: MentionDraft, caret: number) {
  if (caret < 0) return null
  if (draft.mentions.some(m => caret > m.start && caret <= m.end)) return null
  const prefix = draft.content.slice(0, caret)
  const match = /(?:^|[\s([{:;,!?])@([^@\n\r<>]{0,100})$/u.exec(prefix)
  if (!match) return null
  return { start: prefix.lastIndexOf('@'), end: caret, query: match[1] }
}

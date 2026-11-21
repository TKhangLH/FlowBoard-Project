// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { cardCommentSchema, commentRequestSchema, type CommentMention } from './comment'
import { changeMentionDraft, mentionQuery, trimMentionDraft } from './mention'
import { MentionText } from './MentionText'

afterEach(cleanup)
const mention = (start = 3): CommentMention => ({ userId: 'member-b', displayName: 'Trần Thị B', start, end: start + '@Trần Thị B'.length, isActive: true })

describe('mention offsets and safe rendering', () => {
  it('trims UTF-16 offsets including leading spaces and emoji', () => {
    const content = '  😀 @Trần Thị B  '
    expect(trimMentionDraft({ content, mentions: [mention(5)] })).toEqual({
      content: '😀 @Trần Thị B', mentions: [{ userId: 'member-b', start: 3, end: 14 }],
    })
  })
  it('shifts offsets on insertion/deletion before a token, preserves edits after it', () => {
    const draft = { content: '😀 @Trần Thị B!', mentions: [mention()] }
    const inserted = changeMentionDraft(draft, 'ABC😀 @Trần Thị B!')
    expect(inserted.mentions).toEqual([mention(6)])
    expect(changeMentionDraft(inserted, '@Trần Thị B!').mentions).toEqual([mention(0)])
    expect(changeMentionDraft(draft, draft.content + 'OK').mentions).toEqual(draft.mentions)
  })
  it.each(['😀 @Trần XThị B!', '😀 @Trần Th B!', '😀 !'])('drops edited/deleted token: %s', content => {
    expect(changeMentionDraft({ content: '😀 @Trần Thị B!', mentions: [mention()] }, content).mentions).toEqual([])
  })
  it('uses actual edit selection to disambiguate insertion of repeated characters inside a token', () => {
    const draft = { content: '@aaa', mentions: [{ ...mention(0), displayName: 'aaa', end: 4 }] }
    expect(changeMentionDraft(draft, '@aaaa', { start: 2, end: 2 }).mentions).toEqual([])
  })
  it('uses deletion direction when repeated text hides the actual deleted word', () => {
    const draft = { content: '@aaaaaa', mentions: [{ ...mention(0), displayName: 'aaa', end: 4 }] }
    expect(changeMentionDraft(draft, '@aaaa', { start: 3, end: 3, inputType: 'deleteWordBackward' }).mentions).toEqual([])
    expect(changeMentionDraft(draft, '@aaaa', { start: 2, end: 2, inputType: 'deleteWordForward' }).mentions).toEqual([])
    expect(changeMentionDraft(draft, '@aaaa', { start: 6, end: 6, inputType: 'deleteContentBackward' }).mentions).toEqual(draft.mentions)
  })
  it('keeps repeated occurrences, duplicate names with distinct IDs, and inactive snapshots', () => {
    const content = '@Trần Thị B @Trần Thị B @Trần Thị B'
    const mentions = [mention(0), { ...mention(12), userId: 'another-member' }, { ...mention(24), userId: null, isActive: false }]
    expect(changeMentionDraft({ content, mentions }, 'X' + content).mentions).toEqual(mentions.map(m => ({ ...m, start: m.start + 1, end: m.end + 1 })))
    const { container } = render(<MentionText content={content} mentions={mentions} />)
    expect(container.querySelectorAll('span')).toHaveLength(3)
    expect(container.querySelectorAll('[data-mention-active="false"]')).toHaveLength(1)
    expect(container.querySelector('a')).toBeNull()
  })
  it('finds query at caret, allows empty query, and avoids email and existing selections', () => {
    expect(mentionQuery({ content: '@', mentions: [] }, 1)?.query).toBe('')
    expect(mentionQuery({ content: 'Cần @Trần phần sau', mentions: [] }, 9)?.query).toBe('Trần')
    expect(mentionQuery({ content: 'test@example.invalid', mentions: [] }, 12)).toBeNull()
    expect(mentionQuery({ content: '@Trần Thị B', mentions: [mention(0)] }, 5)).toBeNull()
  })
  it('renders raw content safely, without using contentHtml offsets', () => {
    const content = '<img src=x onerror=alert(1)> @Trần Thị B'
    const { container } = render(<MentionText content={content} mentions={[mention(content.indexOf('@'))]} />)
    expect(container.textContent).toBe(content)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('span')?.textContent).toBe('@Trần Thị B')
  })
  it('retains mention fields during parsing and accepts legacy comments', () => {
    const legacy = { id: 'c', cardId: 'card', content: '@Trần Thị B', isEdited: false,
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
      author: { id: 'u', fullName: 'A', email: 'a@example.invalid', avatarUrl: null, initials: 'A' } }
    expect(cardCommentSchema.parse(legacy)).toEqual(legacy)
    const response = { ...legacy, contentHtml: '@Trần Thị B', mentions: [mention(0)] }
    expect(cardCommentSchema.parse(response)).toEqual(response)
    expect(commentRequestSchema.parse({ content: legacy.content, mentions: [] }).mentions).toEqual([])
    expect(commentRequestSchema.safeParse({ content: legacy.content, mentions: [mention(4)] }).success).toBe(false)
  })
})

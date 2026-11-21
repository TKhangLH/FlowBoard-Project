import { describe, expect, it, vi } from 'vitest';
import { createCommentPostgresRepository } from '../src/comments/comment.repository.js';

const CARD_ID = '11111111-1111-4111-8111-111111111111';
const BOARD_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const COMMENT_ID = '44444444-4444-4444-8444-444444444444';
const AVATAR_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

describe('PBI-043 Comment API author.avatarUrl synchronization', () => {
  it('returns author.avatarUrl in getCardComments (both populated and null)', async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ id: CARD_ID, board_id: BOARD_ID }] })
      .mockResolvedValueOnce({ rows: [{ role: 'Member' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: COMMENT_ID,
            cardId: CARD_ID,
            content: 'Bình luận có avatar',
            createdAt: '2026-11-20T10:00:00.000Z',
            updatedAt: '2026-11-20T10:00:00.000Z',
            authorId: USER_ID,
            fullName: 'John Doe',
            email: 'john@example.com',
            avatarUrl: AVATAR_URL,
          },
          {
            id: '55555555-5555-4555-8555-555555555555',
            cardId: CARD_ID,
            content: 'Bình luận chưa có avatar',
            createdAt: '2026-11-20T10:01:00.000Z',
            updatedAt: '2026-11-20T10:01:00.000Z',
            authorId: '66666666-6666-4666-8666-666666666666',
            fullName: 'Jane Doe',
            email: 'jane@example.com',
            avatarUrl: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const repo = createCommentPostgresRepository({ query, connect: vi.fn() } as never);
    const comments = await repo.getCardComments(CARD_ID, USER_ID);

    expect(comments).toHaveLength(2);
    expect(comments[0].author.avatarUrl).toBe(AVATAR_URL);
    expect(comments[1].author.avatarUrl).toBeNull();
    expect(String(query.mock.calls[2][0])).toContain('u.avatar_url AS "avatarUrl"');
  });

  it('returns author.avatarUrl in createComment', async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: CARD_ID, board_id: BOARD_ID }] }) // card FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ role: 'Member' }] }) // caller role
      .mockResolvedValueOnce({
        rows: [{
          id: COMMENT_ID,
          cardId: CARD_ID,
          content: 'Xin chào',
          createdAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-20T10:00:00.000Z',
        }],
      }) // INSERT comment
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> board members
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> previous mentions
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> DELETE
      .mockResolvedValueOnce({
        rows: [{
          id: USER_ID,
          fullName: 'John Doe',
          email: 'john@example.com',
          avatarUrl: AVATAR_URL,
        }],
      }) // SELECT user
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const client = { query: clientQuery, release: vi.fn() };
    const repo = createCommentPostgresRepository({ query: vi.fn(), connect: vi.fn().mockResolvedValue(client) } as never);

    const created = await repo.createComment(CARD_ID, 'Xin chào', USER_ID);
    expect(created.author.avatarUrl).toBe(AVATAR_URL);
    expect(String(clientQuery.mock.calls[7][0])).toContain('avatar_url AS "avatarUrl"');
  });

  it('returns author.avatarUrl in updateComment', async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({
        rows: [{
          id: COMMENT_ID,
          card_id: CARD_ID,
          user_id: USER_ID,
          created_at: '2026-11-20T10:00:00.000Z',
          board_id: BOARD_ID,
        }],
      }) // comment FOR UPDATE
      .mockResolvedValueOnce({ rows: [{ role: 'Member' }] }) // caller role
      .mockResolvedValueOnce({
        rows: [{
          id: COMMENT_ID,
          cardId: CARD_ID,
          content: 'Đã sửa',
          createdAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-20T10:05:00.000Z',
        }],
      }) // UPDATE comment
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> board members
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> previous mentions
      .mockResolvedValueOnce({ rows: [] }) // replaceMentions -> DELETE
      .mockResolvedValueOnce({
        rows: [{
          id: USER_ID,
          fullName: 'John Doe',
          email: 'john@example.com',
          avatarUrl: AVATAR_URL,
        }],
      }) // SELECT user
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    const client = { query: clientQuery, release: vi.fn() };
    const repo = createCommentPostgresRepository({ query: vi.fn(), connect: vi.fn().mockResolvedValue(client) } as never);

    const updated = await repo.updateComment(COMMENT_ID, 'Đã sửa', USER_ID);
    expect(updated.author.avatarUrl).toBe(AVATAR_URL);
    expect(String(clientQuery.mock.calls[7][0])).toContain('avatar_url AS "avatarUrl"');
  });
});

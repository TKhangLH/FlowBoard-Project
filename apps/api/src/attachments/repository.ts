import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { createDbBoardReaders } from '../authorization/repository.js';
import { createBoardAuthorization } from '../authorization/service.js';
import { AttachmentError, type AttachmentDto, type FileInput } from './contracts.js';

export type AttachmentRecord = AttachmentDto & { storageKey: string; deletedAt: Date | null };
export type AttachmentCardContext = ReturnType<typeof context>;
export const isCoverUpload = (row: AttachmentRecord) => row.storageKey.startsWith(`cards/${row.cardId}/covers/`);
const notFound = () => new AttachmentError(404, 'ATTACHMENT_NOT_FOUND', 'Không tìm thấy file đính kèm.');
export function createAttachmentRepository(pool: Pick<Pool, 'connect' | 'query'>) {
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
    catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
    finally { client.release(); }
  }
  const repository = {
    async withCard<T>(userId: string, cardId: string, edit: boolean, work: (tx: AttachmentCardContext) => Promise<T>) {
      if (!userId) throw new AttachmentError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      return transaction(async client => {
        // Follow existing writers' Board -> Card lock order; revalidate ownership after locks.
        const found = await client.query('SELECT l.board_id FROM cards c JOIN lists l ON l.id=c.list_id WHERE c.id=$1', [cardId]);
        if (!found.rows.length) throw new AttachmentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        const boardId = found.rows[0].board_id;
        await client.query('SELECT id FROM boards WHERE id=$1 FOR UPDATE', [boardId]);
        const card = await client.query(`SELECT c.cover_attachment_id, to_jsonb(c)->>'cover_color' AS cover_color, c.is_archived OR l.is_archived AS archived
          FROM cards c JOIN lists l ON l.id=c.list_id WHERE c.id=$1 AND l.board_id=$2 FOR UPDATE OF c`, [cardId, boardId]);
        if (!card.rows.length) throw new AttachmentError(404, 'CARD_NOT_FOUND', 'Không tìm thấy thẻ.');
        await client.query('SELECT user_id FROM board_members WHERE board_id=$1 AND user_id=$2 FOR SHARE', [boardId, userId]);
        await createBoardAuthorization(createDbBoardReaders(client)).assertAllowed({ actor: { userId },
          action: edit ? 'card.update' : 'card.read', target: { kind: 'card', cardId, expectedBoardId: boardId } });
        if (edit && card.rows[0].archived) throw new AttachmentError(403, 'FORBIDDEN', 'Thẻ hoặc danh sách đã được lưu trữ.');
        return work(context(client, cardId, userId, card.rows[0].cover_attachment_id, card.rows[0].cover_color ?? null));
      });
    },
    async reserve(key: string) {
      await pool.query("INSERT INTO attachment_objects(storage_key,delete_after) VALUES ($1,now()+interval '1 hour')", [key]);
    },
    async schedule(key: string) {
      // A COMMIT can succeed even if its acknowledgement is lost. Never compensate a live attachment.
      await pool.query(`UPDATE attachment_objects o SET delete_after=now() WHERE storage_key=$1 AND storage_deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM card_attachments a WHERE a.storage_key=o.storage_key AND a.deleted_at IS NULL)`, [key]);
    },
    async cleanup(remove: (key: string) => Promise<void>, limit = 25, onlyKey?: string) {
      let failures = 0;
      async function syncMetadata() {
        // Do not hold object locks while taking attachment locks: a Card cascade's
        // BEFORE DELETE trigger takes these locks in the opposite order.
        // This separate, bounded statement also repairs a crash after object COMMIT.
        await pool.query(`WITH completed AS (
          SELECT a.id, o.storage_deleted_at FROM card_attachments a
          JOIN attachment_objects o ON o.storage_key=a.storage_key
          WHERE a.deleted_at IS NOT NULL AND a.storage_deleted_at IS NULL AND o.storage_deleted_at IS NOT NULL
            AND ($1::text IS NULL OR a.storage_key=$1)
          ORDER BY a.deleted_at,a.id LIMIT $2 FOR UPDATE OF a SKIP LOCKED
        ) UPDATE card_attachments a SET storage_deleted_at=completed.storage_deleted_at
          FROM completed WHERE a.id=completed.id`, [onlyKey ?? null, limit]);
      }
      await syncMetadata();
      // Each object is locked through external deletion; pending uploads lock the same row.
      // Multiple API processes may safely run this bounded, idempotent cleanup.
      for (let i = 0; i < limit; i++) {
        const found = await transaction(async client => {
          const result = await client.query(`SELECT storage_key FROM attachment_objects
            WHERE delete_after <= now() AND storage_deleted_at IS NULL
              AND ($1::text IS NULL OR storage_key=$1)
            ORDER BY delete_after, storage_key LIMIT 1 FOR UPDATE SKIP LOCKED`, [onlyKey ?? null]);
          if (!result.rows.length) return false;
          const key = result.rows[0].storage_key;
          // A fresh statement AFTER the object lock sees committed metadata even
          // if an old compensation schedule raced the upload's COMMIT.
          const live = await client.query('SELECT id FROM card_attachments WHERE storage_key=$1 AND deleted_at IS NULL LIMIT 1', [key]);
          if (live.rows.length) {
            await client.query('UPDATE attachment_objects SET delete_after=NULL WHERE storage_key=$1', [key]);
            return true;
          }
          let removed = false;
          try {
            await remove(key);
            removed = true;
          } catch {
            failures++;
          }
          // Database errors propagate to transaction rollback, rather than being
          // mistaken for provider failures inside an already aborted transaction.
          if (removed) {
            await client.query('UPDATE attachment_objects SET storage_deleted_at=now() WHERE storage_key=$1', [key]);
          } else {
            await client.query("UPDATE attachment_objects SET delete_after=now()+interval '1 minute' WHERE storage_key=$1", [key]);
          }
          return true;
        });
        if (!found) break;
      }
      await syncMetadata();
      return failures;
    },
  };
  return repository;
}
export type AttachmentRepository = ReturnType<typeof createAttachmentRepository>;

function context(client: PoolClient, cardId: string, userId: string, initialCover: string | null, initialColor: string | null) {
  let coverId = initialCover;
  let color = initialColor;
  async function list(includeDeleted = false): Promise<AttachmentRecord[]> {
    const result = await client.query(`SELECT a.id, a.card_id AS "cardId", a.original_filename AS filename,
      a.mime_type AS "mimeType", a.size_bytes AS "sizeBytes", a.storage_key AS "storageKey",
      a.created_at AS "createdAt", a.deleted_at AS "deletedAt", a.uploaded_by AS "userId", u.full_name AS name
      FROM card_attachments a LEFT JOIN users u ON u.id=a.uploaded_by
      WHERE a.card_id=$1 ${includeDeleted ? '' : 'AND a.deleted_at IS NULL'} ORDER BY a.created_at,a.id`, [cardId]);
    return result.rows.map(row => ({ id: row.id, cardId: row.cardId, filename: row.filename, mimeType: row.mimeType,
      sizeBytes: row.sizeBytes, uploadedBy: { id: row.userId, name: row.name ?? 'Người dùng đã xóa' },
      createdAt: new Date(row.createdAt).toISOString(), isImage: row.mimeType.startsWith('image/'), isCover: row.id === coverId,
      storageKey: row.storageKey, deletedAt: row.deletedAt }));
  }
  async function get(id: string, includeDeleted = false) {
    const row = (await list(includeDeleted)).find(row => row.id === id);
    if (!row) throw notFound(); return row;
  }
  return {
    list, get,
    coverColor: () => color,
    async currentCover() { return coverId ? get(coverId) : null; },
    async cover(id: string | null) {
      if (color !== null) {
        await client.query('UPDATE cards SET cover_attachment_id=$2, cover_color=NULL, updated_at=now() WHERE id=$1', [cardId, id]);
      } else {
        await client.query('UPDATE cards SET cover_attachment_id=$2, updated_at=now() WHERE id=$1', [cardId, id]);
      }
      coverId = id;
      color = null;
    },
    async setCoverColor(value: string) {
      try {
        await client.query('UPDATE cards SET cover_color=$2, cover_attachment_id=NULL, updated_at=now() WHERE id=$1', [cardId, value]);
      } catch (error) {
        if (typeof error === 'object' && error && 'code' in error && error.code === '42703') {
          throw new AttachmentError(503, 'COVER_COLOR_UNAVAILABLE', 'Máy chủ cần cập nhật cơ sở dữ liệu để lưu màu bìa.');
        }
        throw error;
      }
      coverId = null;
      color = value;
    },
    async lockObject(key: string) {
      const result = await client.query('SELECT storage_deleted_at FROM attachment_objects WHERE storage_key=$1 FOR UPDATE', [key]);
      if (!result.rows.length || result.rows[0].storage_deleted_at) throw new Error('Upload reservation expired');
    },
    async insert(id: string, key: string, file: FileInput, asCover = false) {
      await client.query(`INSERT INTO card_attachments(id,card_id,original_filename,mime_type,size_bytes,storage_key,uploaded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`, [id, cardId, file.filename, file.mimeType, file.bytes.length, key, userId]);
      await client.query('UPDATE attachment_objects SET delete_after=NULL WHERE storage_key=$1', [key]);
      if (!asCover) await client.query(`INSERT INTO activity_logs(id,card_id,actor_user_id,action,description) VALUES($1,$2,$3,'ATTACHMENT_ADDED',$4)`,
        [randomUUID(), cardId, userId, `đã đính kèm ${file.mimeType.startsWith('image/') ? 'ảnh' : 'file'} '${file.filename}'`]);
      return get(id);
    },
    async remove(row: AttachmentRecord) {
      if (row.deletedAt) return;
      if (coverId === row.id) { await client.query('UPDATE cards SET cover_attachment_id=NULL,updated_at=now() WHERE id=$1', [cardId]); coverId = null; }
      await client.query('UPDATE card_attachments SET deleted_at=now() WHERE id=$1', [row.id]);
      await client.query('UPDATE attachment_objects SET delete_after=now() WHERE storage_key=$1', [row.storageKey]);
      if (!isCoverUpload(row)) await client.query(`INSERT INTO activity_logs(id,card_id,actor_user_id,action,description) VALUES($1,$2,$3,'ATTACHMENT_REMOVED',$4)`,
        [randomUUID(), cardId, userId, `đã gỡ bỏ đính kèm '${row.filename}'`]);
    },
  };
}

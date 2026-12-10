import { randomUUID } from 'node:crypto';
import { AttachmentError, type AttachmentDto, type FileInput, type StorageProvider } from './contracts.js';
import { isCoverUpload, type AttachmentCardContext, type AttachmentRecord, type AttachmentRepository } from './repository.js';
import { DEFAULT_MIMES, validateFile } from './validation.js';

function dto(row: AttachmentRecord): AttachmentDto {
  const { storageKey: _key, deletedAt: _deleted, ...value } = row; return value;
}
export function createAttachmentService(repo: AttachmentRepository, storage: StorageProvider, allowedMimes = DEFAULT_MIMES,
  onCleanupFailure: () => void = () => {}) {
  async function clean(onlyKey?: string) {
    const failures = await repo.cleanup(key => storage.delete(key), onlyKey ? 1 : 25, onlyKey);
    if (failures) onCleanupFailure();
  }
  const cleanup = () => clean();
  async function retireCover(tx: AttachmentCardContext, previous: AttachmentRecord | null, nextId?: string) {
    if (!previous || previous.id === nextId || !isCoverUpload(previous)) return;
    await tx.remove(previous);
    return previous.storageKey;
  }
  async function cleanRetired(key?: string) {
    if (key) await clean(key).catch(() => {});
  }
  return {
    cleanup,
    async authorize(user: string, card: string) { await repo.withCard(user, card, true, async () => {}); },
    async upload(user: string, card: string, file: FileInput, asCover = false) {
      await repo.withCard(user, card, true, async () => {});
      validateFile(file, allowedMimes);
      if (asCover && !file.mimeType.startsWith('image/')) throw new AttachmentError(422, 'COVER_MUST_BE_IMAGE', 'Chỉ có thể đặt ảnh làm ảnh bìa');
      const id = randomUUID(), key = asCover ? `cards/${card}/covers/${id}` : `cards/${card}/${id}`;
      await repo.reserve(key);
      try {
        const result = await repo.withCard(user, card, true, async tx => {
          const previous = asCover ? await tx.currentCover() : null;
          await tx.lockObject(key);
          await storage.put({ key, bytes: file.bytes, contentType: file.mimeType });
          const inserted = await tx.insert(id, key, file, asCover);
          if (!asCover) return { file: dto(inserted) };
          await tx.cover(id);
          const retired = await retireCover(tx, previous, id);
          return { file: dto({ ...inserted, isCover: true }), retired };
        });
        await cleanRetired(result.retired);
        return result.file;
      } catch (error) {
        // Reservation is committed independently: even a DB outage cannot lose the cleanup key.
        await repo.schedule(key).catch(() => {});
        await clean(key).catch(() => {});
        throw error;
      }
    },
    async list(user: string, card: string) {
      return repo.withCard(user, card, false, async tx => {
        const files = await tx.list();
        const cover = files.find(row => row.isCover);
        const attachments = files.filter(row => !isCoverUpload(row)).map(dto);
        const coverColor = tx.coverColor();
        return { attachments, coverAttachment: cover ? dto(cover) : null, ...(coverColor ? { coverColor } : {}) };
      });
    },
    async url(user: string, card: string, id: string, download: boolean) {
      return repo.withCard(user, card, false, async tx => {
        const row = await tx.get(id);
        return { url: await storage.getSignedUrl(row.storageKey, 300, { filename: row.filename, mimeType: row.mimeType, download }), expiresIn: 300 };
      });
    },
    async setCover(user: string, card: string, id: string) {
      const result = await repo.withCard(user, card, true, async tx => {
        const row = await tx.get(id);
        if (!row.isImage) throw new AttachmentError(422, 'COVER_MUST_BE_IMAGE', 'Chỉ có thể đặt ảnh làm ảnh bìa');
        const previous = await tx.currentCover();
        await tx.cover(id);
        const retired = await retireCover(tx, previous, id);
        return { coverAttachment: dto({ ...row, isCover: true }), retired };
      });
      await cleanRetired(result.retired);
      return { coverAttachment: result.coverAttachment };
    },
    async clearCover(user: string, card: string) {
      const retired = await repo.withCard(user, card, true, async tx => {
        const previous = await tx.currentCover();
        await tx.cover(null);
        return retireCover(tx, previous);
      });
      await cleanRetired(retired);
    },
    async setCoverColor(user: string, card: string, color: string) {
      if (!/^#[0-9a-f]{6}$/.test(color)) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Màu bìa không hợp lệ.');
      const retired = await repo.withCard(user, card, true, async tx => {
        const previous = await tx.currentCover();
        await tx.setCoverColor(color);
        return retireCover(tx, previous);
      });
      await cleanRetired(retired);
      return { coverColor: color };
    },
    async remove(user: string, card: string, id: string) {
      const key = await repo.withCard(user, card, true, async tx => {
        const row = await tx.get(id, true); await tx.remove(row); return row.storageKey;
      });
      // Metadata and log are committed; cleanup failure must not turn a successful delete into a false 5xx.
      await clean(key).catch(() => {});
    },
  };
}
export type AttachmentService = ReturnType<typeof createAttachmentService>;

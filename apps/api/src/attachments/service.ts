import { randomUUID } from 'node:crypto';
import { AttachmentError, type AttachmentDto, type FileInput, type StorageProvider } from './contracts.js';
import type { AttachmentRecord, AttachmentRepository } from './repository.js';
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
  return {
    cleanup,
    async authorize(user: string, card: string) { await repo.withCard(user, card, true, async () => {}); },
    async upload(user: string, card: string, file: FileInput) {
      await repo.withCard(user, card, true, async () => {});
      validateFile(file, allowedMimes);
      const id = randomUUID(), key = `cards/${card}/${id}`;
      await repo.reserve(key);
      try {
        return await repo.withCard(user, card, true, async tx => {
          await tx.lockObject(key);
          await storage.put({ key, bytes: file.bytes, contentType: file.mimeType });
          return dto(await tx.insert(id, key, file));
        });
      } catch (error) {
        // Reservation is committed independently: even a DB outage cannot lose the cleanup key.
        await repo.schedule(key).catch(() => {});
        await clean(key).catch(() => {});
        throw error;
      }
    },
    async list(user: string, card: string) {
      return repo.withCard(user, card, false, async tx => {
        const attachments = (await tx.list()).map(dto);
        const coverColor = tx.coverColor();
        return { attachments, coverAttachment: attachments.find(row => row.isCover) ?? null, ...(coverColor ? { coverColor } : {}) };
      });
    },
    async url(user: string, card: string, id: string, download: boolean) {
      return repo.withCard(user, card, false, async tx => {
        const row = await tx.get(id);
        return { url: await storage.getSignedUrl(row.storageKey, 300, { filename: row.filename, mimeType: row.mimeType, download }), expiresIn: 300 };
      });
    },
    async setCover(user: string, card: string, id: string) {
      return repo.withCard(user, card, true, async tx => {
        const row = await tx.get(id);
        if (!row.isImage) throw new AttachmentError(422, 'COVER_MUST_BE_IMAGE', 'Chỉ có thể đặt ảnh làm ảnh bìa');
        await tx.cover(id); return { coverAttachment: dto(await tx.get(id)) };
      });
    },
    async clearCover(user: string, card: string) { await repo.withCard(user, card, true, tx => tx.cover(null)); },
    async setCoverColor(user: string, card: string, color: string) {
      if (!/^#[0-9a-f]{6}$/.test(color)) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Màu bìa không hợp lệ.');
      await repo.withCard(user, card, true, tx => tx.setCoverColor(color));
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

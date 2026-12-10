import { z } from 'zod'

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const ATTACHMENT_MIMES = ['application/pdf', 'image/png', 'image/jpeg'] as const
export const isAttachmentImage = (mime: string) => mime === 'image/png' || mime === 'image/jpeg'
export function validateAttachment(file: Pick<File, 'size' | 'type'>): string | null {
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Kích thước file không được vượt quá 10MB'
  if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type)) return 'Định dạng file không hợp lệ'
  if (!file.size) return 'File không được rỗng'
  return null
}
// Domain IDs support existing mock Card aliases; HTTP DTOs require server UUIDs.
// Signed URLs never belong in attachment or cover metadata.
export const attachmentSchema = z.object({
  id: z.string().min(1), cardId: z.string().min(1), filename: z.string().min(1),
  sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES), mimeType: z.enum(ATTACHMENT_MIMES),
  uploadedBy: z.object({ id: z.string().min(1).nullable(), name: z.string() }),
  createdAt: z.iso.datetime({ offset: true }), isImage: z.boolean(), isCover: z.boolean(),
}).refine(file => file.isImage === isAttachmentImage(file.mimeType) && (!file.isCover || file.isImage), 'Invalid image flags')
export const attachmentDtoSchema = attachmentSchema.safeExtend({
  id: z.uuid(), cardId: z.uuid(), uploadedBy: z.object({ id: z.uuid().nullable(), name: z.string() }),
})
export type Attachment = z.infer<typeof attachmentSchema>
export const coverColorSchema = z.string().regex(/^#[0-9a-f]{6}$/)
export const attachmentListSchema = z.object({
  attachments: z.array(attachmentDtoSchema), coverAttachment: attachmentDtoSchema.nullable(), coverColor: coverColorSchema.nullish(),
})
export const attachmentSnapshotSchema = z.object({
  cardId: z.string().min(1), attachments: z.array(attachmentSchema), coverAttachment: attachmentSchema.nullable(), coverColor: coverColorSchema.nullish(),
}).superRefine((snapshot, ctx) => {
  const selected = snapshot.attachments.filter(file => file.isCover)
  const cover = snapshot.coverAttachment
  const attachedCover = cover && snapshot.attachments.find(file => file.id === cover.id)
  if ((snapshot.coverAttachment && snapshot.coverColor) || snapshot.attachments.some(file => file.cardId !== snapshot.cardId)
    || new Set(snapshot.attachments.map(file => file.id)).size !== snapshot.attachments.length
    || (cover ? cover.cardId !== snapshot.cardId || !cover.isCover
      || (attachedCover ? selected.length !== 1 || selected[0]?.id !== cover.id : selected.length !== 0)
      : selected.length !== 0)) ctx.addIssue({ code: 'custom', message: 'Invalid attachment snapshot' })
})
export type AttachmentSnapshot = z.infer<typeof attachmentSnapshotSchema>
export interface AttachmentAdapter {
  list(cardId: string, signal: AbortSignal): Promise<AttachmentSnapshot>
  upload(cardId: string, file: File, signal: AbortSignal, progress: (percent: number) => void, asCover?: boolean): Promise<Attachment>
  delete(cardId: string, id: string, signal: AbortSignal): Promise<void>
  setCover(cardId: string, id: string | null, signal: AbortSignal): Promise<Attachment | null>
  setCoverColor(cardId: string, color: string, signal: AbortSignal): Promise<string>
  url(cardId: string, id: string, download: boolean, signal: AbortSignal): Promise<{ url: string; expiresIn: number }>
}
export type AttachmentMutation = { kind: 'upload'; file: File; asCover?: boolean } | { kind: 'delete'; attachmentId: string }
  | { kind: 'cover'; attachmentId: string | null } | { kind: 'color'; color: string }

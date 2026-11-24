import { z } from 'zod'

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024
export const ATTACHMENT_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv', 'application/zip', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'] as const
export const isAttachmentImage = (mime: string) => (ATTACHMENT_MIMES as readonly string[]).includes(mime) && mime.startsWith('image/')
export function validateAttachment(file: Pick<File, 'size' | 'type'>): string | null {
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Kích thước file không được vượt quá 10MB'
  if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type)) return 'Định dạng file không hợp lệ'
  if (!file.size) return 'File không được rỗng'
  return null
}
const imageUrl = z.string().refine(value => /^https?:\/\//i.test(value) || /^data:image\/(png|jpeg|webp|gif);base64,/i.test(value))
export const coverSchema = z.object({ attachmentId: z.string().min(1), url: imageUrl, expiresAt: z.iso.datetime({ offset: true }).nullable() })
export type CardCover = z.infer<typeof coverSchema>
export const attachmentSchema = z.object({
  id: z.string().min(1), cardId: z.string().min(1), name: z.string().min(1),
  size: z.number().int().positive().max(MAX_ATTACHMENT_BYTES), mimeType: z.enum(ATTACHMENT_MIMES),
  uploadedBy: z.object({ id: z.string().min(1), name: z.string() }), createdAt: z.iso.datetime({ offset: true }),
  thumbnail: coverSchema.omit({ attachmentId: true }).nullable(),
})
export type Attachment = z.infer<typeof attachmentSchema>
export const attachmentSnapshotSchema = z.object({ cardId: z.string(), attachments: z.array(attachmentSchema), cover: coverSchema.nullable() }).superRefine((snapshot, ctx) => {
  if (snapshot.attachments.some(item => item.cardId !== snapshot.cardId)
    || new Set(snapshot.attachments.map(item => item.id)).size !== snapshot.attachments.length
    || (snapshot.cover && !snapshot.attachments.some(item => item.id === snapshot.cover?.attachmentId && isAttachmentImage(item.mimeType)))) {
    ctx.addIssue({ code: 'custom', message: 'Invalid attachment snapshot' })
  }
})
export type AttachmentSnapshot = z.infer<typeof attachmentSnapshotSchema>
export interface AttachmentAdapter {
  list(cardId: string, signal: AbortSignal): Promise<AttachmentSnapshot>
  upload(cardId: string, file: File, signal: AbortSignal, progress: (percent: number) => void): Promise<AttachmentSnapshot>
  delete(cardId: string, id: string, signal: AbortSignal): Promise<AttachmentSnapshot>
  setCover(cardId: string, id: string | null, signal: AbortSignal): Promise<AttachmentSnapshot>
  download(cardId: string, id: string, signal: AbortSignal): Promise<string>
}

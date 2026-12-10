import { publishBoardDetailChanges } from '../realtime/board-detail-changes.js';
import multipart from '@fastify/multipart';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BoardAuthorizationError } from '../authorization/service.js';
import { AttachmentError } from './contracts.js';
import type { AttachmentService } from './service.js';
import { LocalStorageProvider } from './storage.js';
import { MAX_BYTES, TOO_LARGE } from './validation.js';

const id = z.uuid().transform(value => value.toLowerCase());
const paramsSchema = z.object({ cardId: id, attachmentId: id.optional() });
export async function attachmentRoutes(app: FastifyInstance, { service }: { service: AttachmentService }) {
  publishBoardDetailChanges(app, 'attachments');
  await app.register(multipart, { limits: { fileSize: MAX_BYTES, files: 1, fields: 0, parts: 1, headerPairs: 100 },
    preservePath: true });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store'); await app.authenticate(request, reply);
    if (reply.sent) return;
    const params = paramsSchema.safeParse(request.params);
    if (!params.success) throw new AttachmentError(400, 'VALIDATION_ERROR', 'ID không hợp lệ.');
    // Check edit rights before the multipart stream is consumed. Service rechecks inside its transaction.
    if (request.method === 'POST') await service.authorize(request.userId!, params.data.cardId);
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AttachmentError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
    if (error instanceof BoardAuthorizationError) return reply.code(error.statusCode).send({
      code: error.statusCode === 503 ? 'AUTHORIZATION_UNAVAILABLE' : error.statusCode === 401 ? 'UNAUTHENTICATED' : 'FORBIDDEN',
      message: 'Không đủ quyền thực hiện thao tác.' });
    const code = (error as { code?: string }).code;
    if (code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ code: 'FILE_TOO_LARGE', message: TOO_LARGE });
    if (code?.startsWith('FST_') && ((error as { statusCode?: number }).statusCode ?? 500) < 500) {
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Yêu cầu phải chứa đúng một file.' });
    }
    request.log.error({ event: 'attachment_request_failed' }, 'Attachment request failed (details withheld)');
    return reply.code(503).send({ code: 'ATTACHMENT_UNAVAILABLE', message: 'Không thể xử lý file. Vui lòng thử lại sau.' });
  });
  const params = (value: unknown) => paramsSchema.parse(value);
  const bodyLimit = { bodyLimit: MAX_BYTES + 16384 };
  async function upload(request: FastifyRequest, asCover = false) {
    let file: { filename: string; mimeType: string; bytes: Buffer } | undefined;
    for await (const part of request.parts()) {
      if (part.type !== 'file' || part.fieldname !== 'file' || file) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Yêu cầu phải chứa đúng một file.');
      const bytes = await part.toBuffer();
      if (part.file.truncated) throw new AttachmentError(413, 'FILE_TOO_LARGE', TOO_LARGE);
      file = { filename: part.filename, mimeType: part.mimetype, bytes };
    }
    if (!file) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Thiếu file đính kèm.');
    const cardId = params(request.params).cardId;
    return asCover ? service.upload(request.userId!, cardId, file, true) : service.upload(request.userId!, cardId, file);
  }
  app.post('/api/cards/:cardId/attachments', bodyLimit, async (request, reply) =>
    reply.code(201).send({ data: await upload(request) }));
  app.post('/api/cards/:cardId/cover', bodyLimit, async (request, reply) =>
    reply.code(201).send({ data: await upload(request, true) }));
  app.get('/api/cards/:cardId/attachments', async request => ({ data: await service.list(request.userId!, params(request.params).cardId) }));
  app.get('/api/cards/:cardId/attachments/:attachmentId/url', async request => {
    const query = z.object({ download: z.enum(['true', 'false']).default('false') }).strict().safeParse(request.query);
    if (!query.success) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Tham số URL không hợp lệ.');
    const p = params(request.params);
    return { data: await service.url(request.userId!, p.cardId, p.attachmentId!, query.data.download === 'true') };
  });
  app.delete('/api/cards/:cardId/attachments/:attachmentId', async request => {
    const p = params(request.params); await service.remove(request.userId!, p.cardId, p.attachmentId!); return { data: null };
  });
  app.put('/api/cards/:cardId/cover', async request => {
    const body = z.union([z.object({ attachmentId: id }).strict(), z.object({ color: z.string().regex(/^#[0-9a-f]{6}$/) }).strict()]).safeParse(request.body);
    if (!body.success) throw new AttachmentError(400, 'VALIDATION_ERROR', 'Ảnh hoặc màu bìa không hợp lệ.');
    const cardId = params(request.params).cardId;
    return { data: 'color' in body.data ? await service.setCoverColor(request.userId!, cardId, body.data.color)
      : await service.setCover(request.userId!, cardId, body.data.attachmentId) };
  });
  app.delete('/api/cards/:cardId/cover', async request => {
    await service.clearCover(request.userId!, params(request.params).cardId); return { data: null };
  });
}
export async function localAttachmentRoutes(app: FastifyInstance, { storage }: { storage: LocalStorageProvider }) {
  // A short-lived bearer capability. Separate from JSON /api normalization and never public static files.
  app.get<{ Params: { token: string } }>('/files/attachments/:token', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer');
    try {
      const file = await storage.readSigned(request.params.token);
      const disposition = file.download || file.mimeType === 'application/pdf' ? 'attachment' : 'inline';
      return reply.type(file.mimeType).header('Content-Disposition', `${disposition}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`).send(file.bytes);
    } catch { return reply.code(404).send({ error: { code: 'FILE_URL_INVALID', message: 'Đường dẫn không hợp lệ hoặc đã hết hạn.' } }); }
  });
}

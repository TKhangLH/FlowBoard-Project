import type { FastifyInstance } from 'fastify';
import type { SearchRepository } from './contracts.js';
import { searchQuerySchema } from './schema.js';

export async function searchRoutes(app: FastifyInstance, { repo }: { repo: SearchRepository }) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    await app.authenticate(request, reply);
  });
  app.get('/api/search', async (request, reply) => {
    const parsed = searchQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Tham số tìm kiếm không hợp lệ.' });
    if (!request.userId) return reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
    try {
      return { data: await repo.search(request.userId, parsed.data) };
    } catch {
      return reply.code(500).send({ code: 'INTERNAL_ERROR', message: 'Không thể tìm kiếm. Vui lòng thử lại sau.' });
    }
  });
}

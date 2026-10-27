import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { z } from 'zod';
import type { Config } from './config.js';
import { authenticateUser, verifyAccessToken, createAccessToken } from './auth.js';
import type { FastifyReply, FastifyRequest } from 'fastify';

declare module 'fastify' {
  interface FastifyRequest { userId: string | null }
  interface FastifyInstance { authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void> }
}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
}).strict();

export async function buildApp(options: { config: Config; now?: () => Date; logger?: boolean }) {
  const { config } = options;
  const now = options.now ?? (() => new Date());
  const app = Fastify({ logger: options.logger });

  await app.register(cookie);
  await app.register(cors, { origin: true, credentials: true });

  app.decorateRequest('userId', null);

  app.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization;
    const raw = header?.match(/^Bearer ([^\s]+)$/i)?.[1];
    if (!raw) {
      reply.code(401).send({ message: 'Yêu cầu đăng nhập.' });
      return;
    }
    try {
      const payload = await verifyAccessToken(config, raw);
      request.userId = payload.sub;
    } catch {
      reply.code(401).send({ message: 'Phiên đăng nhập không hợp lệ.' });
      return;
    }
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ message: 'Email hoặc mật khẩu không hợp lệ.' });
    }
    const { email, password } = parsed.data;
    const user = await authenticateUser(email, password);
    if (!user) {
      return reply.status(401).send({ message: 'Email hoặc mật khẩu không hợp lệ.' });
    }
    const issued = Math.floor(now().getTime() / 1000);
    const token = createAccessToken(config, user.id, issued);
    return reply.status(200).send({ accessToken: token, user: { id: user.id, email: user.email, name: user.fullName } });
  });

  return app;
}
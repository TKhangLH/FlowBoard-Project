import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthError } from '../auth.js';
import { emailSchema } from '../auth-validation.js';
import {
  INVALID_VERIFY_MESSAGE,
  RESEND_SUCCESS_MESSAGE,
  VERIFY_SUCCESS_MESSAGE,
  type EmailVerificationService,
} from './service.js';

const verifySchema = z.object({ token: z.string().min(1).max(4096) }).strict();
const resendSchema = z.object({ email: emailSchema.optional() }).strict();

export interface EmailVerificationRoutesOptions {
  service: EmailVerificationService;
  origins: string[];
  resolveAuthenticatedUserId?: (request: FastifyRequest) => Promise<string | null>;
}

export async function emailVerificationRoutes(
  app: FastifyInstance,
  options: EmailVerificationRoutesOptions,
) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!request.headers.origin || !options.origins.includes(request.headers.origin)) {
      throw new AuthError(403, 'Nguồn yêu cầu không được phép.');
    }
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      throw new AuthError(415, 'Yêu cầu phải dùng application/json.');
    }
  });

  app.post('/verify-email', async request => {
    const parsed = verifySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AuthError(400, INVALID_VERIFY_MESSAGE);
    }
    await options.service.verify(parsed.data.token);
    return { data: { verified: true }, message: VERIFY_SUCCESS_MESSAGE };
  });

  app.post('/resend-verification', async request => {
    const body = request.body ?? {};
    const parsed = resendSchema.safeParse(body);
    if (!parsed.success) {
      throw new AuthError(400, 'Vui lòng nhập email hợp lệ.');
    }

    let email = parsed.data.email;
    if (!email && options.resolveAuthenticatedUserId) {
      const userId = await options.resolveAuthenticatedUserId(request);
      if (userId) {
        email = (await options.service.resolveEmailForUser(userId)) ?? undefined;
      }
    }

    if (!email) {
      throw new AuthError(400, 'Vui lòng nhập email hợp lệ.');
    }

    await options.service.resend(email);
    return { data: null, message: RESEND_SUCCESS_MESSAGE };
  });
}

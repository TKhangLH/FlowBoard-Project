import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AuthError } from '../auth.js';
import { emailSchema, passwordSchema, PASSWORD_POLICY_MESSAGE } from '../auth-validation.js';
import { FORGOT_MESSAGE, RESET_MESSAGE, INVALID_RESET_MESSAGE, type PasswordResetService } from './service.js';

const forgotSchema = z.object({ email: emailSchema }).strict();
const resetSchema = z.object({ token: z.string().min(1).max(4096), password: passwordSchema,
  confirmPassword: z.string().max(1024) }).strict().refine(body => body.password === body.confirmPassword,
  { path: ['confirmPassword'], message: 'Mật khẩu không khớp' });

export async function passwordResetRoutes(app: FastifyInstance, options: { service: PasswordResetService; origins: string[];
  clearRefresh: (reply: import('fastify').FastifyReply) => void }) {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (!request.headers.origin || !options.origins.includes(request.headers.origin)) throw new AuthError(403, 'Nguồn yêu cầu không được phép.');
    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) throw new AuthError(415, 'Yêu cầu phải dùng application/json.');
  });
  app.post('/forgot-password', async request => {
    const parsed = forgotSchema.safeParse(request.body);
    if (!parsed.success) throw new AuthError(400, 'Vui lòng nhập email hợp lệ.');
    await options.service.forgot(parsed.data.email);
    return { data: null, message: FORGOT_MESSAGE };
  });
  app.post('/reset-password', async (request, reply) => {
    const parsed = resetSchema.safeParse(request.body);
    if (!parsed.success) {
      const issues = parsed.error.issues;
      throw new AuthError(400, issues.some(issue => issue.path[0] === 'password') ? PASSWORD_POLICY_MESSAGE
        : issues.some(issue => issue.path[0] === 'confirmPassword') ? 'Mật khẩu không khớp' : INVALID_RESET_MESSAGE);
    }
    await options.service.reset(parsed.data.token, parsed.data.password);
    options.clearRefresh(reply);
    return { data: null, message: RESET_MESSAGE };
  });
}

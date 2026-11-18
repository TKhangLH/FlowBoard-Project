import { z } from 'zod';
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email({ message: 'Vui lòng nhập email hợp lệ.' }));
export const PASSWORD_POLICY_MESSAGE = 'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.';
export const passwordSchema = z.string().min(8, PASSWORD_POLICY_MESSAGE).max(1024, PASSWORD_POLICY_MESSAGE)
  .refine(value => /[A-Z]/.test(value) && /[a-z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9]/.test(value),
    { message: PASSWORD_POLICY_MESSAGE });

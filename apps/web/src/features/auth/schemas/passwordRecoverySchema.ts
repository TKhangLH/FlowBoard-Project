import { z } from 'zod'

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Vui lòng nhập email.')
    .max(254, 'Email không được quá 254 ký tự.').email('Vui lòng nhập email hợp lệ.'),
})

// Same policy as docs/database-design-auth.md. Never trim a password.
export const newPasswordSchema = z.string()
  .min(8, 'Mật khẩu phải có ít nhất 8 ký tự.')
  .max(1024, 'Mật khẩu không được quá 1024 ký tự.')
  .regex(/[A-Z]/, 'Mật khẩu cần có chữ hoa.')
  .regex(/[a-z]/, 'Mật khẩu cần có chữ thường.')
  .regex(/[0-9]/, 'Mật khẩu cần có số.')
  .regex(/[^A-Za-z0-9]/, 'Mật khẩu cần có ký tự đặc biệt.')

export const resetPasswordSchema = z.object({
  password: newPasswordSchema,
  confirmPassword: z.string().min(1, 'Vui lòng xác nhận mật khẩu.'),
}).refine(value => value.password === value.confirmPassword, {
  path: ['confirmPassword'], message: 'Xác nhận mật khẩu không khớp.',
})

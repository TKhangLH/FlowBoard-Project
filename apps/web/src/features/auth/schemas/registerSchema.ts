import { z } from 'zod'

export const PASSWORD_POLICY_MESSAGE =
  'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, 'Vui lòng nhập tên đầy đủ.')
      .max(255, 'Tên đầy đủ không được vượt quá 255 ký tự.'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .pipe(z.email({ message: 'Vui lòng nhập email hợp lệ.' })),
    password: z
      .string()
      .min(8, PASSWORD_POLICY_MESSAGE)
      .max(1024, PASSWORD_POLICY_MESSAGE)
      .refine(
        (val) =>
          /[A-Z]/.test(val) &&
          /[a-z]/.test(val) &&
          /[0-9]/.test(val) &&
          /[^A-Za-z0-9]/.test(val),
        { message: PASSWORD_POLICY_MESSAGE },
      ),
    confirmPassword: z.string().min(1, 'Vui lòng xác nhận mật khẩu.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp.',
    path: ['confirmPassword'],
  })

export type RegisterFormValues = z.infer<typeof registerSchema>

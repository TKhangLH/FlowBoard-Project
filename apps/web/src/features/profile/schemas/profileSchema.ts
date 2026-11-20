import { z } from 'zod'

export const updateNameSchema = z.object({
  fullName: z
    .string()
    .transform((val) => val.trim())
    .refine((val) => val.length > 0, {
      message: 'Tên hiển thị không được để trống',
    })
    .refine((val) => val.length <= 255, {
      message: 'Tên hiển thị tối đa 255 ký tự',
    }),
})

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, 'Vui lòng nhập mật khẩu cũ'),
    newPassword: z
      .string()
      .min(8, 'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?])/,
        'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.'
      ),
    confirmPassword: z.string().min(1, 'Vui lòng xác nhận mật khẩu mới'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Mật khẩu mới và xác nhận mật khẩu không khớp',
    path: ['confirmPassword'],
  })

export function validateAvatarFile(file: File): { valid: boolean; error?: string } {
  const MAX_SIZE = 2 * 1024 * 1024 // 2MB
  if (file.size > MAX_SIZE) {
    return {
      valid: false,
      error: 'Kích thước ảnh không được vượt quá 2MB',
    }
  }

  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp']
  const allowedExtensions = ['.jpg', '.jpeg', '.png', '.webp']
  const fileName = file.name.toLowerCase()
  const hasValidExtension = allowedExtensions.some((ext) => fileName.endsWith(ext))
  const hasValidMime = allowedMimeTypes.includes(file.type.toLowerCase())

  if (!hasValidMime && !hasValidExtension) {
    return {
      valid: false,
      error: 'Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP.',
    }
  }

  return { valid: true }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Không thể đọc file ảnh dưới dạng DataURL.'))
      }
    }
    reader.onerror = () => reject(new Error('Lỗi khi đọc file ảnh.'))
    reader.readAsDataURL(file)
  })
}

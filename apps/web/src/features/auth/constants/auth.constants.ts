import type { AuthErrorCode } from '../types/auth.types'

export const AUTH_ERROR_CODES: Record<string, AuthErrorCode> = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  UNVERIFIED_ACCOUNT: 'UNVERIFIED_ACCOUNT',
  GOOGLE_NOT_LINKED: 'GOOGLE_NOT_LINKED',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const

export const AUTH_MESSAGES = {
  LOGIN_SUCCESS: 'Đăng nhập thành công.',
  REGISTER_SUCCESS: 'Đăng ký tài khoản thành công.',
  INVALID_CREDENTIALS:
    'Email hoặc mật khẩu không đúng. Vui lòng thử lại.',
  EMAIL_ALREADY_EXISTS:
    'Email này đã được sử dụng. Bạn có muốn đăng nhập không?',
  UNVERIFIED_ACCOUNT:
    'Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn.',
  GOOGLE_NOT_LINKED:
    'Đăng nhập Google chưa được hỗ trợ. Vui lòng đăng nhập bằng email và mật khẩu.',
  SYSTEM_ERROR:
    'Đã xảy ra lỗi trong quá trình xử lý. Vui lòng thử lại sau.',
} as const

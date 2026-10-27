import type { AuthErrorCode } from '../types/auth.types'

export const AUTH_ERROR_CODES: Record<string, AuthErrorCode> = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  UNVERIFIED_ACCOUNT: 'UNVERIFIED_ACCOUNT',
  GOOGLE_NOT_LINKED: 'GOOGLE_NOT_LINKED',
  UNKNOWN_ERROR: 'UNKNOWN_ERROR',
} as const

export const AUTH_MESSAGES = {
  MOCK_SUCCESS_LOGIN:
    'Đăng nhập mô phỏng thành công — chưa kết nối API và trang bảng điều khiển',
  MOCK_SUCCESS_GOOGLE:
    'Đăng nhập Google mô phỏng thành công — chưa kết nối OAuth và trang bảng điều khiển',
  INVALID_CREDENTIALS:
    'Email hoặc mật khẩu không đúng. Vui lòng thử lại.',
  UNVERIFIED_ACCOUNT:
    'Tài khoản của bạn chưa được xác minh. Vui lòng kiểm tra email của bạn.',
  GOOGLE_NOT_LINKED:
    'Tài khoản Google của bạn chưa được liên kết với FlowBoard. Vui lòng đăng nhập bằng email & mật khẩu hoặc tạo tài khoản mới.',
  SYSTEM_ERROR:
    'Đã xảy ra lỗi trong quá trình đăng nhập. Vui lòng thử lại sau.',
} as const

import { ApiError, apiRequest } from '../../../api'

function post(path: string, body: object, signal?: AbortSignal) {
  return apiRequest<void>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }, { refreshOnUnauthorized: false })
}

export function requestPasswordReset(email: string, signal?: AbortSignal) {
  return post('/api/auth/forgot-password', { email }, signal)
}

export function resetPassword(token: string, password: string, confirmPassword: string, signal?: AbortSignal) {
  return post('/api/auth/reset-password', { token, password, confirmPassword }, signal)
}

export const RECOVERY_SENT_MESSAGE = 'Nếu email có trong hệ thống, bạn sẽ nhận được liên kết đặt lại mật khẩu. Vui lòng kiểm tra hộp thư và thư rác.'
export const INVALID_RESET_LINK_MESSAGE = 'Token đặt lại mật khẩu đã hết hạn hoặc không hợp lệ'
export const RESET_SUCCESS_MESSAGE = 'Mật khẩu của bạn đã được đặt lại thành công. Vui lòng đăng nhập.'

export function isInvalidResetLink(error: unknown) {
  return error instanceof ApiError && (
    error.status === 400 && error.message === INVALID_RESET_LINK_MESSAGE ||
    error.status === 401 || error.status === 410
  )
}

export function recoveryErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 400 && [
    'Mật khẩu không khớp',
    'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
  ].includes(error.message)) return error.message
  if (error instanceof ApiError && error.status === 429) {
    return 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi một lúc rồi thử lại.'
  }
  if (error instanceof ApiError && [404, 501].includes(error.status)) {
    return 'Chức năng khôi phục mật khẩu hiện chưa khả dụng. Vui lòng thử lại sau.'
  }
  // Never display a backend message that could disclose whether an email exists.
  return 'Không thể gửi yêu cầu. Vui lòng kiểm tra kết nối và thử lại.'
}

import { apiRequest } from '../../../api'
import { useAuthStore } from '../stores/useAuthStore'

export interface VerifyEmailResponse {
  data: {
    verified: boolean
  }
  message?: string
}

export interface ResendVerificationResponse {
  data: null
  message?: string
}

function getAuthHeaders(): HeadersInit {
  const token = useAuthStore.getState().token
  if (!token) return {}
  return {
    Authorization: `Bearer ${token}`,
  }
}

export const emailVerificationApi = {
  async verifyEmail(token: string): Promise<{ verified: boolean; message: string }> {
    const res = await apiRequest<VerifyEmailResponse>('/api/auth/verify-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token }),
    })
    return {
      verified: res.data?.verified ?? true,
      message: res.message ?? 'Xác minh email thành công.',
    }
  },

  async resendVerification(email?: string): Promise<{ message: string }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((getAuthHeaders() as Record<string, string>) || {}),
    }

    const payload = email ? { email } : {}

    const res = await apiRequest<ResendVerificationResponse>(
      '/api/auth/resend-verification',
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }
    )

    return {
      message:
        res.message ??
        'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.',
    }
  },
}

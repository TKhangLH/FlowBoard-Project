import { apiRequest } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import type {
  UserProfile,
  ChangePasswordPayload,
  ChangePasswordResponse,
  EmailNotificationSettings,
  UpdateEmailNotificationSettingsInput,
} from '../types/profile.types'

function getAuthOptions() {
  const session = useAuthStore.getState()
  return {
    accessToken: session.token,
    onAccessToken: (token: string) => useAuthStore.setState({ token }),
    onUnauthorized: () => useAuthStore.getState().logout(),
  }
}

export const userProfileApi = {
  async getProfile(): Promise<UserProfile> {
    const res = await apiRequest<{ data: UserProfile }>(
      '/api/users/me',
      { method: 'GET' },
      getAuthOptions()
    )
    return res.data
  },

  async updateName(fullName: string): Promise<UserProfile> {
    const res = await apiRequest<{ data: UserProfile }>(
      '/api/users/me',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, name: fullName }),
      },
      getAuthOptions()
    )
    return res.data
  },

  async changePassword(payload: ChangePasswordPayload): Promise<ChangePasswordResponse['data']> {
    const res = await apiRequest<ChangePasswordResponse>(
      '/api/users/me/password',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      getAuthOptions()
    )
    return res.data
  },

  async uploadAvatar(dataUrl: string): Promise<UserProfile> {
    const res = await apiRequest<{ data: UserProfile }>(
      '/api/users/me/avatar',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, avatar: dataUrl }),
      },
      getAuthOptions()
    )
    return res.data
  },

  async deleteAvatar(): Promise<UserProfile> {
    const res = await apiRequest<{ data: UserProfile }>(
      '/api/users/me/avatar',
      {
        method: 'DELETE',
      },
      getAuthOptions()
    )
    return res.data
  },

  async getNotificationSettings(): Promise<EmailNotificationSettings> {
    const res = await apiRequest<{ data: EmailNotificationSettings }>(
      '/api/users/me/notification-settings',
      { method: 'GET' },
      getAuthOptions()
    )
    return res.data
  },

  async updateNotificationSettings(
    payload: UpdateEmailNotificationSettingsInput
  ): Promise<EmailNotificationSettings> {
    const res = await apiRequest<{ data: EmailNotificationSettings; message?: string }>(
      '/api/users/me/notification-settings',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      getAuthOptions()
    )
    return res.data
  },
}

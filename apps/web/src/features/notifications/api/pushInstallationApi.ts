import { apiRequest } from '../../../api'
import { useAuthStore } from '../../auth/stores/useAuthStore'

function getAuthOptions() {
  const session = useAuthStore.getState()
  return {
    accessToken: session.token,
    onAccessToken: (token: string) => useAuthStore.setState({ token }),
    onUnauthorized: () => useAuthStore.getState().logout(),
  }
}

export const pushInstallationApi = {
  async register(fid: string): Promise<void> {
    await apiRequest('/api/push/installations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fid }),
    }, getAuthOptions())
  },

  async remove(fid: string): Promise<void> {
    await apiRequest('/api/push/installations', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fid }),
    }, getAuthOptions())
  },
}

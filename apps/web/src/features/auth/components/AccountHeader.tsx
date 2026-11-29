import { LogOut } from 'lucide-react'
import { AppHeader } from '../../../shared/components/AppHeader'
import { NotificationBell } from '../../notifications/components/NotificationBell'
import { UserAvatar } from '../../boards/components/UserAvatar'
import { isMockMode } from '../../../dataMode'
import { useAuthStore } from '../stores/useAuthStore'

function openProfile() {
  const from = `${window.location.pathname}${window.location.search}`
  window.history.pushState({ profileFrom: from }, '', isMockMode() ? '/profile?data=mock' : '/profile')
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function AccountHeader({ badge }: { badge: string }) {
  const user = useAuthStore(state => state.user)
  const logout = useAuthStore(state => state.logout)
  const name = user?.name || user?.email || 'Người dùng'

  return <AppHeader badge={badge} width="fluid">
    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
      <NotificationBell />
      <button type="button" aria-label="Xem hồ sơ cá nhân" title="Quản lý hồ sơ cá nhân" onClick={openProfile}
        className="flex items-center gap-2 rounded-lg p-1 text-left transition-colors hover:bg-[var(--clr-surface-hover)]">
        <UserAvatar name={name} avatarUrl={user?.avatarUrl} />
        <span className="hidden max-w-32 truncate text-sm font-medium text-[var(--clr-text-muted)] lg:inline-block xl:max-w-48">{name}</span>
      </button>
      <button type="button" aria-label="Đăng xuất" onClick={logout}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--clr-border)] bg-[var(--clr-surface-page)] px-2 py-1.5 text-xs font-medium text-[var(--clr-text-muted)] hover:bg-[var(--clr-surface-hover)] sm:px-3">
        <LogOut className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden sm:inline">Đăng xuất</span>
      </button>
    </div>
  </AppHeader>
}

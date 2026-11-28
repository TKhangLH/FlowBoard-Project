import { Bell, BellOff, Loader2 } from 'lucide-react'
import { isMockMode } from '../../../dataMode'
import type { usePushNotifications } from '../hooks/usePushNotifications'

interface PushNotificationControlProps {
  push: ReturnType<typeof usePushNotifications>
}

export function PushNotificationControl({ push }: PushNotificationControlProps) {

  if (isMockMode()) return null

  return (
    <div className="border-b px-4 py-3" style={{ borderColor: 'var(--clr-border)' }}>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--clr-text)]">Thông báo trên trình duyệt</p>
          <p className="mt-0.5 text-[11px] text-[var(--clr-text-muted)]">
            {push.enabled ? 'Đang bật cho thiết bị này' : 'Nhận thông báo khi FlowBoard chạy nền'}
          </p>
        </div>
        <button
          type="button"
          disabled={push.isWorking || !push.configured || !push.supported}
          onClick={() => void (push.enabled ? push.disable() : push.enable())}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-[var(--clr-text)] transition-colors hover:bg-[var(--clr-surface-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          style={{ borderColor: 'var(--clr-border)' }}
          aria-label={push.enabled ? 'Tắt thông báo trên trình duyệt' : 'Bật thông báo trên trình duyệt'}
        >
          {push.isWorking ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : push.enabled ? <BellOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Bell className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{push.enabled ? 'Tắt' : 'Bật'}</span>
        </button>
      </div>
      {!push.configured && (
        <p className="mt-2 text-[11px] text-amber-400" role="status">
          Firebase Web Push chưa được cấu hình cho ứng dụng này.
        </p>
      )}
      {push.configured && !push.supported && (
        <p className="mt-2 text-[11px] text-amber-400" role="status">
          Trình duyệt này chưa hỗ trợ thông báo đẩy.
        </p>
      )}
      {push.error && (
        <p className="mt-2 text-[11px] text-rose-400" role="alert">{push.error}</p>
      )}
    </div>
  )
}

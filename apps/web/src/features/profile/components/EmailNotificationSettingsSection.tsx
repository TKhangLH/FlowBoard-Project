import React, { useState, useEffect } from 'react'
import { Bell, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react'
import { userProfileApi } from '../api/userProfileApi'
import type { EmailNotificationSettings } from '../types/profile.types'

interface EmailNotificationSettingsSectionProps {
  onSuccess?: (message: string) => void
}

interface NotificationOption {
  key: keyof Pick<EmailNotificationSettings, 'cardAssigned' | 'cardComment' | 'commentMention'>
  title: string
  description: string
}

const NOTIFICATION_OPTIONS: NotificationOption[] = [
  {
    key: 'cardAssigned',
    title: 'Khi tôi được gán vào thẻ',
    description: 'Nhận email khi bạn được phân công làm người phụ trách thẻ công việc',
  },
  {
    key: 'cardComment',
    title: 'Khi có bình luận mới trên thẻ',
    description: 'Nhận email khi có bình luận mới trên các thẻ mà bạn đang được gán',
  },
  {
    key: 'commentMention',
    title: 'Khi được nhắc tên (@mention)',
    description: 'Nhận email ngay khi có thành viên nhắc đến bạn (@tên) trong bình luận',
  },
]

export function EmailNotificationSettingsSection({
  onSuccess,
}: EmailNotificationSettingsSectionProps) {
  const [serverSettings, setServerSettings] = useState<EmailNotificationSettings | null>(null)
  const [draftSettings, setDraftSettings] = useState<Pick<
    EmailNotificationSettings,
    'cardAssigned' | 'cardComment' | 'commentMention'
  >>({
    cardAssigned: true,
    cardComment: true,
    commentMention: true,
  })

  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [fetchError, setFetchError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [localSuccessMsg, setLocalSuccessMsg] = useState<string | null>(null)

  // Tải cấu hình từ API khi component mount
  useEffect(() => {
    let isMounted = true

    userProfileApi
      .getNotificationSettings()
      .then((data) => {
        if (!isMounted) return
        setServerSettings(data)
        setDraftSettings({
          cardAssigned: data.cardAssigned,
          cardComment: data.cardComment,
          commentMention: data.commentMention,
        })
      })
      .catch((err) => {
        if (!isMounted) return
        setFetchError(
          err instanceof Error
            ? err.message
            : 'Không thể tải cài đặt thông báo email. Vui lòng thử lại.'
        )
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })

    return () => {
      isMounted = false
    }
  }, [])

  // Tự ẩn thông báo thành công sau 4 giây
  useEffect(() => {
    if (!localSuccessMsg) return
    const timer = setTimeout(() => setLocalSuccessMsg(null), 4000)
    return () => clearTimeout(timer)
  }, [localSuccessMsg])

  // Kiểm tra xem có thay đổi so với cấu hình trên máy chủ không
  const isDirty = serverSettings
    ? draftSettings.cardAssigned !== serverSettings.cardAssigned ||
      draftSettings.cardComment !== serverSettings.cardComment ||
      draftSettings.commentMention !== serverSettings.commentMention
    : false

  const handleToggle = (key: keyof typeof draftSettings) => {
    if (isSaving || isLoading) return
    setDraftSettings((prev) => ({
      ...prev,
      [key]: !prev[key],
    }))
    if (saveError) setSaveError(null)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isDirty || isSaving || isLoading) return

    setIsSaving(true)
    setSaveError(null)
    setLocalSuccessMsg(null)

    try {
      const updated = await userProfileApi.updateNotificationSettings({
        cardAssigned: draftSettings.cardAssigned,
        cardComment: draftSettings.cardComment,
        commentMention: draftSettings.commentMention,
      })

      setServerSettings(updated)
      setDraftSettings({
        cardAssigned: updated.cardAssigned,
        cardComment: updated.cardComment,
        commentMention: updated.commentMention,
      })

      const successText = 'Cập nhật cài đặt thông báo email thành công'
      setLocalSuccessMsg(successText)
      if (onSuccess) {
        onSuccess(successText)
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật cài đặt thông báo email. Vui lòng thử lại.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section
      className="profile-page__panel rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-xl"
      aria-label="Cài đặt thông báo"
    >
      <div className="flex items-center gap-3 border-b border-gray-800/80 pb-4 mb-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
          <Bell className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-gray-100">Cài đặt thông báo email</h3>
          <p className="text-xs text-gray-400">
            Tùy chọn các loại sự kiện bạn muốn nhận thông báo qua email từ FlowBoard
          </p>
        </div>
      </div>

      {fetchError && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-sm text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{fetchError}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-sm text-red-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{saveError}</span>
        </div>
      )}

      {localSuccessMsg && (
        <div
          role="status"
          className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/40 p-3 text-sm text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{localSuccessMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-8 text-gray-400 gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-purple-400" aria-hidden="true" />
          <span role="status" className="sr-only">Đang tải cài đặt thông báo...</span>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="profile-notification__list divide-y divide-gray-800/60 rounded-xl border border-gray-800 bg-gray-900/40">
            {NOTIFICATION_OPTIONS.map((opt) => {
              const checked = draftSettings[opt.key]
              return (
                <div
                  key={opt.key}
                  className="profile-notification__option flex items-center justify-between p-4 transition-colors hover:bg-gray-800/30"
                >
                  <div className="pr-4">
                    <button
                      type="button"
                      disabled={isSaving || isLoading}
                      onClick={() => handleToggle(opt.key)}
                      className="block text-left text-sm font-medium text-gray-200 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {opt.title}
                    </button>
                    <p className="text-xs text-gray-400 mt-0.5">{opt.description}</p>
                  </div>

                  <button
                    id={`notification-switch-${opt.key}`}
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={opt.title}
                    disabled={isSaving || isLoading}
                    onClick={() => handleToggle(opt.key)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-900 disabled:cursor-not-allowed disabled:opacity-50 ${
                      checked ? 'bg-indigo-600' : 'bg-gray-700'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                        checked ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )
            })}
          </div>

          <div className={`flex items-center pt-2 ${isDirty ? 'justify-between' : 'justify-end'}`}>
            {isDirty && <span className="text-xs text-gray-500">Có thay đổi chưa lưu</span>}
            <button
              type="submit"
              disabled={!isDirty || isSaving || isLoading}
              className="inline-flex items-center gap-2 rounded-xl bg-purple-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-purple-600/25 transition-all hover:bg-purple-500 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{isSaving ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

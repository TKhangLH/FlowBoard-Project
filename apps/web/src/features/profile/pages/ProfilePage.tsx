import React, { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  AlertCircle,
  Lock,
  User as UserIcon,
  Mail,
  Loader2,
  Eye,
  EyeOff,
  Trash2,
} from 'lucide-react'
import { useAuthStore } from '../../auth'
import { AppHeader, PageContainer, PageHeading } from '../../../shared'
import { userProfileApi } from '../api/userProfileApi'
import {
  updateNameSchema,
  changePasswordSchema,
  validateAvatarFile,
  readFileAsDataUrl,
} from '../schemas/profileSchema'
import { EmailNotificationSettingsSection } from '../components/EmailNotificationSettingsSection'
import { GoogleAccountLink } from '../components/GoogleAccountLink'

interface ProfilePageProps {
  onBack?: () => void
}

export function ProfilePage({ onBack }: ProfilePageProps) {
  const user = useAuthStore((state) => state.user)

  // State thông tin cá nhân
  const [displayName, setDisplayName] = useState(user?.name ?? '')
  const [nameError, setNameError] = useState<string | null>(null)
  const [isNameUpdating, setIsNameUpdating] = useState(false)

  // State đổi mật khẩu
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [isPasswordChanging, setIsPasswordChanging] = useState(false)
  const [showOldPass, setShowOldPass] = useState(false)
  const [showNewPass, setShowNewPass] = useState(false)
  const [showConfirmPass, setShowConfirmPass] = useState(false)

  // State avatar
  const [avatarPreview, setAvatarPreview] = useState<string | null>(user?.avatarUrl ?? null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [isAvatarUploading, setIsAvatarUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // State toast thông báo thành công
  const [successToast, setSuccessToast] = useState<string | null>(null)

  useEffect(() => {
    if (user?.name) setDisplayName(user.name)
    if (user?.avatarUrl !== undefined) setAvatarPreview(user.avatarUrl)
  }, [user])

  useEffect(() => {
    if (!successToast) return
    const timer = setTimeout(() => setSuccessToast(null), 5000)
    return () => clearTimeout(timer)
  }, [successToast])

  // Lấy dữ liệu profile mới nhất khi vào trang
  useEffect(() => {
    let isMounted = true
    userProfileApi
      .getProfile()
      .then((profile) => {
        if (!isMounted) return
        const updatedName = profile.fullName || profile.name
        setDisplayName(updatedName)
        setAvatarPreview(profile.avatarUrl)
        useAuthStore.setState((state) => ({
          user: state.user
            ? {
                ...state.user,
                name: updatedName,
                avatarUrl: profile.avatarUrl ?? undefined,
                isEmailVerified: profile.isEmailVerified,
              }
            : null,
        }))
      })
      .catch(() => {
        // Fallback to existing auth store user info
      })
    return () => {
      isMounted = false
    }
  }, [])

  // 1. Xử lý đổi tên hiển thị
  const handleUpdateName = async (e: React.FormEvent) => {
    e.preventDefault()
    setNameError(null)

    const parseResult = updateNameSchema.safeParse({ fullName: displayName })
    if (!parseResult.success) {
      setNameError(parseResult.error.issues[0]?.message ?? 'Tên hiển thị không hợp lệ')
      return
    }

    setIsNameUpdating(true)
    try {
      const updated = await userProfileApi.updateName(parseResult.data.fullName)
      const newName = updated.fullName || updated.name
      useAuthStore.setState((state) => ({
        user: state.user ? { ...state.user, name: newName } : null,
      }))
      setDisplayName(newName)
      setSuccessToast('Cập nhật hồ sơ thành công')
    } catch (err) {
      setNameError(
        err instanceof Error ? err.message : 'Không thể cập nhật tên hiển thị. Vui lòng thử lại.'
      )
    } finally {
      setIsNameUpdating(false)
    }
  }

  // 2. Xử lý đổi mật khẩu
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError(null)

    const parseResult = changePasswordSchema.safeParse({
      oldPassword,
      newPassword,
      confirmPassword,
    })

    if (!parseResult.success) {
      setPasswordError(
        parseResult.error.issues[0]?.message ?? 'Thông tin mật khẩu không hợp lệ'
      )
      return
    }

    setIsPasswordChanging(true)
    try {
      const result = await userProfileApi.changePassword({
        oldPassword,
        newPassword,
        confirmPassword,
      })

      // Cập nhật accessToken mới để duy trì phiên đăng nhập
      if (result.accessToken) {
        useAuthStore.setState({ token: result.accessToken })
      }

      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setSuccessToast('Thay đổi mật khẩu thành công')
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Đổi mật khẩu thất bại. Vui lòng thử lại.'
      )
    } finally {
      setIsPasswordChanging(false)
    }
  }

  // 3. Xử lý chọn và upload avatar
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setAvatarError(null)
    const validation = validateAvatarFile(file)
    if (!validation.valid) {
      setAvatarError(validation.error ?? 'File ảnh không hợp lệ')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setIsAvatarUploading(true)
    try {
      const dataUrl = await readFileAsDataUrl(file)
      setAvatarPreview(dataUrl)

      const updated = await userProfileApi.uploadAvatar(dataUrl)
      useAuthStore.setState((state) => ({
        user: state.user
          ? { ...state.user, avatarUrl: updated.avatarUrl ?? undefined }
          : null,
      }))
      setAvatarPreview(updated.avatarUrl)
      setSuccessToast('Tải ảnh đại diện thành công')
    } catch (err) {
      setAvatarError(
        err instanceof Error ? err.message : 'Tải ảnh đại diện thất bại. Vui lòng thử lại.'
      )
    } finally {
      setIsAvatarUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // Xóa ảnh đại diện
  const handleDeleteAvatar = async () => {
    setAvatarError(null)
    setIsAvatarUploading(true)
    try {
      await userProfileApi.deleteAvatar()
      setAvatarPreview(null)
      useAuthStore.setState((state) => ({
        user: state.user ? { ...state.user, avatarUrl: undefined } : null,
      }))
      setSuccessToast('Đã gỡ ảnh đại diện')
    } catch (err) {
      setAvatarError(
        err instanceof Error ? err.message : 'Không thể gỡ ảnh đại diện. Vui lòng thử lại.'
      )
    } finally {
      setIsAvatarUploading(false)
    }
  }

  const handleBackToWorkspace = () => {
    if (onBack) {
      onBack()
    } else {
      window.history.pushState(null, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  }

  // Chữ cái viết tắt
  const initials = user?.name
    ? user.name
        .split(' ')
        .map((p) => p[0])
        .filter(Boolean)
        .slice(-2)
        .join('')
        .toUpperCase()
    : 'U'

  return (
    <div
      className="profile-page min-h-screen pb-16"
      style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}
    >
      <AppHeader badge="Hồ sơ cá nhân" />
      <PageContainer width="contained" className="pt-8">
        {/* Nút quay lại */}
        <div className="mb-6">
          <button
            type="button"
            onClick={handleBackToWorkspace}
            className="inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors hover:bg-[var(--clr-surface-hover)]"
            style={{ color: 'var(--clr-text-muted)' }}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Quay lại Bảng làm việc</span>
          </button>
        </div>

        {/* Tiêu đề trang */}
        <div className="mb-8 border-b border-gray-800/80 pb-6">
          <PageHeading
            title="Hồ sơ cá nhân"
            description="Quản lý thông tin định danh, ảnh đại diện và bảo mật tài khoản FlowBoard của bạn"
          />
        </div>

        {/* Thông báo thành công toàn trang */}
        {successToast && (
          <div
            role="status"
            className="mb-6 flex items-center gap-3 rounded-2xl border p-4 text-sm shadow-xl animate-fadeIn"
            style={{
              borderColor: 'var(--clr-due-done-border)',
              backgroundColor: 'var(--clr-due-done-bg)',
              color: 'var(--clr-due-done-text)',
            }}
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="font-medium">{successToast}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          {/* CỘT TRÁI: Ảnh đại diện & Thông tin tổng quan */}
          <div className="space-y-6 lg:col-span-1">
            <section
              className="profile-page__panel flex flex-col items-center rounded-2xl border border-gray-800 bg-[#121824] p-6 text-center shadow-xl"
              aria-label="Ảnh đại diện"
            >
              <div className="relative mb-4 group">
                <div className="profile-page__avatar flex h-32 w-32 items-center justify-center overflow-hidden rounded-full border-2 border-indigo-500/40 bg-gradient-to-tr from-indigo-900/60 to-purple-900/60 shadow-inner">
                  {avatarPreview ? (
                    <img
                      src={avatarPreview}
                      alt={`Ảnh đại diện của ${user?.name ?? 'người dùng'}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl font-bold tracking-wider text-indigo-200">
                      {initials}
                    </span>
                  )}
                </div>

                {/* Nút trigger upload ảnh */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAvatarUploading}
                  className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg transition-transform hover:scale-110 hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-indigo-400 active:scale-95 disabled:opacity-50"
                  title="Chọn ảnh đại diện mới"
                  aria-label="Tải lên ảnh đại diện"
                >
                  {isAvatarUploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  onChange={handleFileChange}
                  className="hidden"
                  data-testid="avatar-file-input"
                />
              </div>

              <h2 className="text-lg font-semibold text-gray-100">{user?.name || 'Người dùng'}</h2>
              <p className="text-xs text-gray-400 mt-0.5">{user?.email}</p>

              {/* Thông báo lỗi avatar */}
              {avatarError && (
                <div
                  role="alert"
                  className="mt-4 flex w-full items-start gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-left text-xs text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
                  <span>{avatarError}</span>
                </div>
              )}

              <div className="mt-5 flex w-full flex-col gap-2 border-t border-gray-800/80 pt-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isAvatarUploading}
                  className="profile-page__secondary-button w-full rounded-xl border border-gray-700 bg-gray-800/60 px-4 py-2 text-xs font-semibold text-gray-200 transition-colors hover:bg-gray-700 hover:text-white disabled:opacity-50"
                >
                  {isAvatarUploading ? 'Đang tải lên...' : 'Tải lên ảnh mới'}
                </button>
                {avatarPreview && (
                  <button
                    type="button"
                    onClick={handleDeleteAvatar}
                    disabled={isAvatarUploading}
                    className="inline-flex items-center justify-center gap-1.5 text-xs text-red-400 hover:text-red-300 py-1 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Gỡ ảnh đại diện</span>
                  </button>
                )}
                <span className="text-[11px] text-gray-500 mt-1">
                  Định dạng JPG, PNG, WEBP. Tối đa 2MB.
                </span>
              </div>
            </section>
          </div>

          {/* CỘT PHẢI: Form Cập nhật thông tin & Đổi mật khẩu */}
          <div className="space-y-8 lg:col-span-2">
            {/* 1. Form Thông tin cơ bản */}
            <section
              className="profile-page__panel rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-xl"
              aria-label="Thông tin cơ bản"
            >
              <div className="flex items-center gap-3 border-b border-gray-800/80 pb-4 mb-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  <UserIcon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-100">Thông tin cơ bản</h3>
                  <p className="text-xs text-gray-400">
                    Tên hiển thị của bạn trên các thẻ công việc và bình luận
                  </p>
                </div>
              </div>

              {nameError && (
                <div
                  role="alert"
                  className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-sm text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{nameError}</span>
                </div>
              )}

              <form onSubmit={handleUpdateName} className="space-y-4">
                <div>
                  <label
                    htmlFor="profile-email"
                    className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5"
                  >
                    Email (không thể thay đổi)
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-500">
                      <Mail className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <input
                      id="profile-email"
                      type="email"
                      disabled
                      value={user?.email ?? ''}
                      className="profile-page__input w-full rounded-xl border border-gray-800 bg-gray-900/60 py-2.5 pl-9 pr-4 text-sm text-gray-400 cursor-not-allowed opacity-80"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="profile-display-name"
                    className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5"
                  >
                    Tên hiển thị
                  </label>
                  <div className="relative">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-gray-400">
                      <UserIcon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <input
                      id="profile-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value)
                        if (nameError) setNameError(null)
                      }}
                      placeholder="Nhập tên hiển thị của bạn"
                      className="profile-page__input w-full rounded-xl border border-gray-700 bg-gray-950/70 py-2.5 pl-9 pr-4 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isNameUpdating}
                    className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-600/25 transition-all hover:bg-indigo-500 active:scale-95 disabled:opacity-50"
                  >
                    {isNameUpdating && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    <span>{isNameUpdating ? 'Đang lưu...' : 'Lưu thay đổi'}</span>
                  </button>
                </div>
              </form>
            </section>

            {/* 2. Form Đổi mật khẩu */}
            <section
              className="profile-page__panel rounded-2xl border border-gray-800 bg-[#121824] p-6 shadow-xl"
              aria-label="Thay đổi mật khẩu"
            >
              <div className="flex items-center gap-3 border-b border-gray-800/80 pb-4 mb-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-100">Thay đổi mật khẩu</h3>
                  <p className="text-xs text-gray-400">
                    Cập nhật mật khẩu để bảo vệ tài khoản FlowBoard của bạn
                  </p>
                </div>
              </div>

              {passwordError && (
                <div
                  role="alert"
                  className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/40 p-3 text-sm text-red-200"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                  <span>{passwordError}</span>
                </div>
              )}

              <form onSubmit={handleChangePassword} className="space-y-4">
                {/* Mật khẩu cũ */}
                <div>
                  <label
                    htmlFor="old-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5"
                  >
                    Mật khẩu cũ
                  </label>
                  <div className="relative">
                    <input
                      id="old-password"
                      type={showOldPass ? 'text' : 'password'}
                      value={oldPassword}
                      onChange={(e) => {
                        setOldPassword(e.target.value)
                        if (passwordError) setPasswordError(null)
                      }}
                      placeholder="Nhập mật khẩu hiện tại"
                      className="profile-page__input w-full rounded-xl border border-gray-700 bg-gray-950/70 py-2.5 pl-4 pr-10 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOldPass(!showOldPass)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-200"
                      aria-label={showOldPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showOldPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Mật khẩu mới */}
                <div>
                  <label
                    htmlFor="new-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5"
                  >
                    Mật khẩu mới
                  </label>
                  <div className="relative">
                    <input
                      id="new-password"
                      type={showNewPass ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value)
                        if (passwordError) setPasswordError(null)
                      }}
                      placeholder="Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)"
                      className="profile-page__input w-full rounded-xl border border-gray-700 bg-gray-950/70 py-2.5 pl-4 pr-10 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass(!showNewPass)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-200"
                      aria-label={showNewPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showNewPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* Xác nhận mật khẩu mới */}
                <div>
                  <label
                    htmlFor="confirm-password"
                    className="block text-xs font-semibold uppercase tracking-wider text-gray-400 mb-1.5"
                  >
                    Xác nhận mật khẩu mới
                  </label>
                  <div className="relative">
                    <input
                      id="confirm-password"
                      type={showConfirmPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value)
                        if (passwordError) setPasswordError(null)
                      }}
                      placeholder="Nhập lại mật khẩu mới"
                      className="profile-page__input w-full rounded-xl border border-gray-700 bg-gray-950/70 py-2.5 pl-4 pr-10 text-sm text-gray-100 placeholder-gray-500 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass(!showConfirmPass)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-gray-200"
                      aria-label={showConfirmPass ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showConfirmPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isPasswordChanging}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-amber-600/25 transition-all hover:bg-amber-500 active:scale-95 disabled:opacity-50"
                  >
                    {isPasswordChanging && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>{isPasswordChanging ? 'Đang cập nhật...' : 'Thay đổi mật khẩu'}</span>
                  </button>
                </div>
              </form>
            </section>

            {/* 3. Cài đặt thông báo email (PBI-050) */}
            <GoogleAccountLink key={user?.id} onSuccess={setSuccessToast} />
            <EmailNotificationSettingsSection onSuccess={(msg) => setSuccessToast(msg)} />
          </div>
        </div>
      </PageContainer>
    </div>
  )
}

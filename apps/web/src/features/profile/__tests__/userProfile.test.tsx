// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { ProfilePage } from '../pages/ProfilePage'
import { userProfileApi } from '../api/userProfileApi'
import { useAuthStore } from '../../auth'
import * as profileSchema from '../schemas/profileSchema'

describe('[PBI-043] FE: Quản lý Hồ sơ cá nhân (user_profile.feature)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useAuthStore.setState({
      user: {
        id: 'user-test-1',
        name: 'Nguyễn Văn A',
        email: 'nguyenvana@example.com',
        avatarUrl: undefined,
        isEmailVerified: true,
      },
      token: 'test-token',
      isAuthenticated: true,
    })
  })

  afterEach(() => {
    cleanup()
  })

  // =========================================================================
  // Scenario 1: Xem thông tin hồ sơ cá nhân
  // =========================================================================
  it('Scenario 1: hiển thị chính xác tên, email và ảnh đại diện hiện tại', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: 'https://example.com/avatar.jpg',
      isEmailVerified: true,
    })

    render(<ProfilePage />)

    // Kiểm tra email hiển thị ở trường readonly
    const emailInput = screen.getByLabelText(/Email/i) as HTMLInputElement
    expect(emailInput.value).toBe('nguyenvana@example.com')
    expect(emailInput.disabled).toBe(true)

    // Kiểm tra tên hiển thị
    await waitFor(() => {
      const nameInput = screen.getByLabelText(/Tên hiển thị/i) as HTMLInputElement
      expect(nameInput.value).toBe('Nguyễn Văn A')
    })

    // Kiểm tra avatar hiển thị
    const img = screen.getByAltText(/Ảnh đại diện của/i) as HTMLImageElement
    expect(img).toBeDefined()
    expect(img.src).toContain('https://example.com/avatar.jpg')
  })

  // =========================================================================
  // Scenario 2: Cập nhật tên hiển thị thành công
  // =========================================================================
  it('Scenario 2: cập nhật tên hiển thị mới "John Doe" và hiện thông báo "Cập nhật hồ sơ thành công"', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const updateSpy = vi.spyOn(userProfileApi, 'updateName').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'John Doe',
      name: 'John Doe',
      avatarUrl: null,
      isEmailVerified: true,
    })

    render(<ProfilePage />)

    const nameInput = screen.getByLabelText(/Tên hiển thị/i) as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: 'John Doe' } })

    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('John Doe')
      expect(screen.getByText('Cập nhật hồ sơ thành công')).toBeDefined()
      // Đồng bộ vào useAuthStore
      expect(useAuthStore.getState().user?.name).toBe('John Doe')
    })
  })

  // =========================================================================
  // Scenario 3: Thay đổi mật khẩu thành công
  // =========================================================================
  it('Scenario 3: đổi mật khẩu thành công, hiển thị "Thay đổi mật khẩu thành công" và cập nhật token mới', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const changePassSpy = vi.spyOn(userProfileApi, 'changePassword').mockResolvedValueOnce({
      accessToken: 'new-rotated-jwt-token',
    })

    render(<ProfilePage />)

    const oldPassInput = screen.getByLabelText(/^Mật khẩu cũ$/i)
    const newPassInput = screen.getByLabelText(/^Mật khẩu mới$/i)
    const confirmPassInput = screen.getByLabelText(/^Xác nhận mật khẩu mới$/i)

    fireEvent.change(oldPassInput, { target: { value: 'OldPass@123' } })
    fireEvent.change(newPassInput, { target: { value: 'NewPass@456' } })
    fireEvent.change(confirmPassInput, { target: { value: 'NewPass@456' } })

    const submitBtn = screen.getByRole('button', { name: 'Thay đổi mật khẩu' })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(changePassSpy).toHaveBeenCalledWith({
        oldPassword: 'OldPass@123',
        newPassword: 'NewPass@456',
        confirmPassword: 'NewPass@456',
      })
      expect(screen.getByText('Thay đổi mật khẩu thành công')).toBeDefined()
      // Token được cập nhật
      expect(useAuthStore.getState().token).toBe('new-rotated-jwt-token')
    })
  })

  // =========================================================================
  // Scenario 4: Tải ảnh đại diện thành công
  // =========================================================================
  it('Scenario 4: chọn ảnh "avatar.jpg" < 2MB tải lên thành công và hiện "Tải ảnh đại diện thành công"', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    vi.spyOn(profileSchema, 'readFileAsDataUrl').mockResolvedValueOnce('data:image/jpeg;base64,mockValidImage')

    const uploadSpy = vi.spyOn(userProfileApi, 'uploadAvatar').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: 'https://example.com/new-avatar.jpg',
      isEmailVerified: true,
    })

    render(<ProfilePage />)

    const file = new File(['dummy-content'], 'avatar.jpg', { type: 'image/jpeg' })
    const fileInput = screen.getByTestId('avatar-file-input') as HTMLInputElement

    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith('data:image/jpeg;base64,mockValidImage')
      expect(screen.getByText('Tải ảnh đại diện thành công')).toBeDefined()
      expect(useAuthStore.getState().user?.avatarUrl).toBe('https://example.com/new-avatar.jpg')
    })
  })

  // =========================================================================
  // Scenario 5: Cập nhật tên hiển thị thất bại do tên trống
  // =========================================================================
  it('Scenario 5: báo lỗi "Tên hiển thị không được để trống" khi xóa hết nội dung tên', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const updateSpy = vi.spyOn(userProfileApi, 'updateName')

    render(<ProfilePage />)

    const nameInput = screen.getByLabelText(/Tên hiển thị/i) as HTMLInputElement
    fireEvent.change(nameInput, { target: { value: '   ' } })

    const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' })
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(screen.getByText('Tên hiển thị không được để trống')).toBeDefined()
      expect(updateSpy).not.toHaveBeenCalled()
      expect(useAuthStore.getState().user?.name).toBe('Nguyễn Văn A')
    })
  })

  // =========================================================================
  // Scenario 6: Thay đổi mật khẩu thất bại do mật khẩu cũ không đúng
  // =========================================================================
  it('Scenario 6: báo lỗi "Mật khẩu cũ không đúng" khi nhập sai mật khẩu cũ', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    vi.spyOn(userProfileApi, 'changePassword').mockRejectedValueOnce(
      new Error('Mật khẩu cũ không đúng')
    )

    render(<ProfilePage />)

    fireEvent.change(screen.getByLabelText(/^Mật khẩu cũ$/i), { target: { value: 'WrongOldPass' } })
    fireEvent.change(screen.getByLabelText(/^Mật khẩu mới$/i), { target: { value: 'NewPass@456' } })
    fireEvent.change(screen.getByLabelText(/^Xác nhận mật khẩu mới$/i), {
      target: { value: 'NewPass@456' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Thay đổi mật khẩu' }))

    await waitFor(() => {
      expect(screen.getByText('Mật khẩu cũ không đúng')).toBeDefined()
    })
  })

  // =========================================================================
  // Scenario 7: Thay đổi mật khẩu thất bại do mật khẩu mới không khớp
  // =========================================================================
  it('Scenario 7: báo lỗi "Mật khẩu mới và xác nhận mật khẩu không khớp" khi xác nhận lệch', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const changePassSpy = vi.spyOn(userProfileApi, 'changePassword')

    render(<ProfilePage />)

    fireEvent.change(screen.getByLabelText(/^Mật khẩu cũ$/i), { target: { value: 'OldPass@123' } })
    fireEvent.change(screen.getByLabelText(/^Mật khẩu mới$/i), { target: { value: 'NewPass@456' } })
    fireEvent.change(screen.getByLabelText(/^Xác nhận mật khẩu mới$/i), {
      target: { value: 'MismatchPass@789' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Thay đổi mật khẩu' }))

    await waitFor(() => {
      expect(screen.getByText('Mật khẩu mới và xác nhận mật khẩu không khớp')).toBeDefined()
      expect(changePassSpy).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Scenario 8: Tải ảnh đại diện thất bại do file quá lớn (> 2MB)
  // =========================================================================
  it('Scenario 8: báo lỗi "Kích thước ảnh không được vượt quá 2MB" khi file > 2MB', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const uploadSpy = vi.spyOn(userProfileApi, 'uploadAvatar')

    render(<ProfilePage />)

    // Tạo file giả lập > 2MB (2.5MB)
    const largeFile = new File(['a'.repeat(100)], 'large_avatar.jpg', { type: 'image/jpeg' })
    Object.defineProperty(largeFile, 'size', { value: 2.5 * 1024 * 1024 })

    const fileInput = screen.getByTestId('avatar-file-input') as HTMLInputElement
    fireEvent.change(fileInput, { target: { files: [largeFile] } })

    await waitFor(() => {
      expect(screen.getByText('Kích thước ảnh không được vượt quá 2MB')).toBeDefined()
      expect(uploadSpy).not.toHaveBeenCalled()
    })
  })

  // =========================================================================
  // Scenario 9: Tải ảnh đại diện thất bại do định dạng file không hợp lệ
  // =========================================================================
  it('Scenario 9: báo lỗi "Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP." khi chọn document.pdf', async () => {
    vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
      id: 'user-test-1',
      email: 'nguyenvana@example.com',
      fullName: 'Nguyễn Văn A',
      name: 'Nguyễn Văn A',
      avatarUrl: null,
      isEmailVerified: true,
    })

    const uploadSpy = vi.spyOn(userProfileApi, 'uploadAvatar')

    render(<ProfilePage />)

    const invalidFile = new File(['pdf-content'], 'document.pdf', { type: 'application/pdf' })

    const fileInput = screen.getByTestId('avatar-file-input') as HTMLInputElement
    fireEvent.change(fileInput, { target: { files: [invalidFile] } })

    await waitFor(() => {
      expect(
        screen.getByText('Định dạng ảnh không hợp lệ. Vui lòng chọn JPG, PNG hoặc WEBP.')
      ).toBeDefined()
      expect(uploadSpy).not.toHaveBeenCalled()
    })
  })
})

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { EmailNotificationSettingsSection } from '../components/EmailNotificationSettingsSection'
import { userProfileApi } from '../api/userProfileApi'

describe('[PBI-050] FE: Cài đặt thông báo qua Email (email_notification.feature)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  it('Scenario 1: Tải và hiển thị đầy đủ 3 loại thông báo với trạng thái từ API', async () => {
    vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
      cardAssigned: true,
      cardComment: true,
      commentMention: false,
      updatedAt: '2026-11-20T12:00:00.000Z',
    })

    render(<EmailNotificationSettingsSection />)

    // Kiểm tra ban đầu đang loading
    expect(screen.getByText('Đang tải cài đặt thông báo...')).toBeDefined()

    // Chờ tải xong và kiểm tra 3 options
    await waitFor(() => {
      expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      expect(screen.getByText('Khi có bình luận mới trên thẻ')).toBeDefined()
      expect(screen.getByText('Khi được nhắc tên (@mention)')).toBeDefined()
    })

    const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
    const switchComment = screen.getByRole('switch', { name: 'Khi có bình luận mới trên thẻ' })
    const switchMention = screen.getByRole('switch', { name: 'Khi được nhắc tên (@mention)' })

    expect(switchAssigned.getAttribute('aria-checked')).toBe('true')
    expect(switchComment.getAttribute('aria-checked')).toBe('true')
    expect(switchMention.getAttribute('aria-checked')).toBe('false')

    // Ban đầu chưa thay đổi gì nên nút lưu bị disabled
    const saveButton = screen.getByRole('button', { name: 'Lưu thay đổi' })
    expect((saveButton as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Cài đặt đã được đồng bộ')).toBeDefined()
  })

  it('Scenario 2: Người dùng có thể tắt thông báo khi được gán vào thẻ và lưu thành công', async () => {
    vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
      cardAssigned: true,
      cardComment: true,
      commentMention: true,
      updatedAt: null,
    })

    const updateSpy = vi.spyOn(userProfileApi, 'updateNotificationSettings').mockResolvedValueOnce({
      cardAssigned: false,
      cardComment: true,
      commentMention: true,
      updatedAt: '2026-11-21T07:00:00.000Z',
    })

    const onSuccessMock = vi.fn()
    render(<EmailNotificationSettingsSection onSuccess={onSuccessMock} />)

    await waitFor(() => {
      expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
    })

    const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
    expect(switchAssigned.getAttribute('aria-checked')).toBe('true')

    // Click tắt "Khi tôi được gán vào thẻ"
    fireEvent.click(switchAssigned)
    expect(switchAssigned.getAttribute('aria-checked')).toBe('false')

    // Nút Lưu thay đổi sáng lên (enabled)
    const saveButton = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement
    expect(saveButton.disabled).toBe(false)
    expect(screen.getByText('Có thay đổi chưa lưu')).toBeDefined()

    // Bấm "Lưu thay đổi"
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        cardAssigned: false,
        cardComment: true,
        commentMention: true,
      })
      expect(screen.getByText('Cập nhật cài đặt thông báo email thành công')).toBeDefined()
      expect(onSuccessMock).toHaveBeenCalledWith('Cập nhật cài đặt thông báo email thành công')
      expect(saveButton.disabled).toBe(true)
    })
  })

  it('Scenario 3: Xử lý hiển thị thông báo lỗi khi API lưu trả về lỗi', async () => {
    vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
      cardAssigned: true,
      cardComment: true,
      commentMention: true,
      updatedAt: null,
    })

    vi.spyOn(userProfileApi, 'updateNotificationSettings').mockRejectedValueOnce(
      new Error('Máy chủ gặp sự cố, vui lòng thử lại sau.')
    )

    render(<EmailNotificationSettingsSection />)

    await waitFor(() => {
      expect(screen.getByText('Khi có bình luận mới trên thẻ')).toBeDefined()
    })

    const switchComment = screen.getByRole('switch', { name: 'Khi có bình luận mới trên thẻ' })
    fireEvent.click(switchComment)

    const saveButton = screen.getByRole('button', { name: 'Lưu thay đổi' })
    fireEvent.click(saveButton)

    await waitFor(() => {
      expect(screen.getByText('Máy chủ gặp sự cố, vui lòng thử lại sau.')).toBeDefined()
    })

    // Trạng thái của switch vẫn giữ nguyên lựa chọn của người dùng để họ thử lại
    expect(switchComment.getAttribute('aria-checked')).toBe('false')
  })

  it('Scenario 4: Xử lý hiển thị thông báo lỗi khi tải cấu hình ban đầu thất bại', async () => {
    vi.spyOn(userProfileApi, 'getNotificationSettings').mockRejectedValueOnce(
      new Error('Không thể kết nối đến máy chủ.')
    )

    render(<EmailNotificationSettingsSection />)

    await waitFor(() => {
      expect(screen.getByText('Không thể kết nối đến máy chủ.')).toBeDefined()
    })
  })
})

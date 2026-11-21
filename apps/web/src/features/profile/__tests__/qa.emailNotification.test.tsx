// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { ProfilePage } from '../pages/ProfilePage'
import { EmailNotificationSettingsSection } from '../components/EmailNotificationSettingsSection'
import { userProfileApi } from '../api/userProfileApi'
import { useAuthStore } from '../../auth'

describe('[QA Independent Acceptance Test Suite] [PBI-050] Cài đặt thông báo qua Email', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    useAuthStore.setState({
      user: {
        id: 'qa-tester-id',
        name: 'QA Inspector',
        email: 'qa.inspector@flowboard.local',
        avatarUrl: undefined,
        isEmailVerified: true,
      },
      token: 'qa-mock-bearer-token',
      isAuthenticated: true,
    })
  })

  afterEach(() => {
    cleanup()
  })

  // =========================================================================
  // TEST SUITE 1: HIỂN THỊ VÀ TRẠNG THÁI KHỞI TẠO (BLACKBOX RENDERING)
  // =========================================================================
  describe('Test Suite 1: Hiển thị & Trạng thái khởi tạo', () => {
    it('QA-TC-01: Hiển thị đầy đủ 3 loại thông báo với trạng thái từ API trên trang Profile', async () => {
      vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
        id: 'qa-tester-id',
        email: 'qa.inspector@flowboard.local',
        fullName: 'QA Inspector',
        name: 'QA Inspector',
        avatarUrl: null,
        isEmailVerified: true,
      })

      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: false,
        commentMention: true,
        updatedAt: '2026-11-20T10:00:00.000Z',
      })

      render(<ProfilePage />)

      // Chờ section thông báo xuất hiện
      await waitFor(() => {
        expect(screen.getByText('Cài đặt thông báo email')).toBeDefined()
      })

      // Kiểm tra sự hiện diện của cả 3 loại cấu hình
      expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      expect(screen.getByText('Khi có bình luận mới trên thẻ')).toBeDefined()
      expect(screen.getByText('Khi được nhắc tên (@mention)')).toBeDefined()

      // Kiểm tra trạng thái ARIA switch tương ứng với dữ liệu máy chủ
      const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
      const switchComment = screen.getByRole('switch', { name: 'Khi có bình luận mới trên thẻ' })
      const switchMention = screen.getByRole('switch', { name: 'Khi được nhắc tên (@mention)' })

      expect(switchAssigned.getAttribute('aria-checked')).toBe('true')
      expect(switchComment.getAttribute('aria-checked')).toBe('false')
      expect(switchMention.getAttribute('aria-checked')).toBe('true')
    })
  })

  // =========================================================================
  // TEST SUITE 2: DIRTY CHECK & ĐIỀU KHIỂN NÚT LƯU THAY ĐỔI
  // =========================================================================
  describe('Test Suite 2: Dirty Check & Trạng thái Nút Lưu', () => {
    it('QA-TC-02: Nút Lưu bị khóa khi chưa thay đổi, mở khi có thay đổi, và tự khóa lại nếu hoàn tác về ban đầu', async () => {
      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: true,
        commentMention: true,
        updatedAt: null,
      })

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      })

      const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement
      const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })

      // Bước 1: Ban đầu chưa thay đổi -> nút Lưu disabled, không hiện trạng thái đồng bộ
      expect(saveBtn.disabled).toBe(true)
      expect(screen.queryByText('Cài đặt đã được đồng bộ')).toBeNull()

      // Bước 2: Người dùng gạt tắt -> nút Lưu được kích hoạt (enabled)
      fireEvent.click(switchAssigned)
      expect(switchAssigned.getAttribute('aria-checked')).toBe('false')
      expect(saveBtn.disabled).toBe(false)
      expect(screen.getByText('Có thay đổi chưa lưu')).toBeDefined()

      // Bước 3: Người dùng gạt bật lại như cũ -> nút Lưu tự động disabled trở lại
      fireEvent.click(switchAssigned)
      expect(switchAssigned.getAttribute('aria-checked')).toBe('true')
      expect(saveBtn.disabled).toBe(true)
      expect(screen.queryByText('Cài đặt đã được đồng bộ')).toBeNull()
    })
  })

  // =========================================================================
  // TEST SUITE 3: HAPPY PATHS - LƯU CẤU HÌNH & PHẢN HỒI
  // =========================================================================
  describe('Test Suite 3: Cập nhật & Phản hồi thành công', () => {
    it('QA-TC-03: Thay đổi 1 loại thông báo, lưu thành công và hiển thị phản hồi trên giao diện ProfilePage', async () => {
      vi.spyOn(userProfileApi, 'getProfile').mockResolvedValueOnce({
        id: 'qa-tester-id',
        email: 'qa.inspector@flowboard.local',
        fullName: 'QA Inspector',
        name: 'QA Inspector',
        avatarUrl: null,
        isEmailVerified: true,
      })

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
        updatedAt: '2026-11-21T07:30:00.000Z',
      })

      render(<ProfilePage />)

      await waitFor(() => {
        expect(screen.getByText('Cài đặt thông báo email')).toBeDefined()
      })

      const notifSection = screen.getByRole('region', { name: 'Cài đặt thông báo' })
      const switchAssigned = within(notifSection).getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
      fireEvent.click(switchAssigned)

      const saveBtn = within(notifSection).getByRole('button', { name: 'Lưu thay đổi' })
      fireEvent.click(saveBtn)

      // Kiểm tra API được gọi đúng và có phản hồi thông báo
      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith({
          cardAssigned: false,
          cardComment: true,
          commentMention: true,
        })
        // Toast thông báo thành công xuất hiện
        const toastElements = screen.getAllByText('Cập nhật cài đặt thông báo email thành công')
        expect(toastElements.length).toBeGreaterThanOrEqual(1)
      })
    })

    it('QA-TC-04: Thay đổi cùng lúc nhiều switch và lưu thành công', async () => {
      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: true,
        commentMention: true,
        updatedAt: null,
      })

      const updateSpy = vi.spyOn(userProfileApi, 'updateNotificationSettings').mockResolvedValueOnce({
        cardAssigned: false,
        cardComment: false,
        commentMention: true,
        updatedAt: '2026-11-21T07:35:00.000Z',
      })

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      })

      const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
      const switchComment = screen.getByRole('switch', { name: 'Khi có bình luận mới trên thẻ' })

      // Tắt cả 2 loại
      fireEvent.click(switchAssigned)
      fireEvent.click(switchComment)

      const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' })
      fireEvent.click(saveBtn)

      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith({
          cardAssigned: false,
          cardComment: false,
          commentMention: true,
        })
        expect(screen.getByText('Cập nhật cài đặt thông báo email thành công')).toBeDefined()
      })
    })
  })

  // =========================================================================
  // TEST SUITE 4: NEGATIVE PATHS & RESILIENCE (XỬ LÝ LỖI & PHÒNG THỦ)
  // =========================================================================
  describe('Test Suite 4: Xử lý lỗi & Khả năng chịu lỗi (Resilience)', () => {
    it('QA-TC-05: Khóa nút Lưu và các Switch trong suốt thời gian in-flight request (chống double-submit)', async () => {
      let resolvePromise: (val: any) => void
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve
      })

      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: true,
        commentMention: true,
        updatedAt: null,
      })

      vi.spyOn(userProfileApi, 'updateNotificationSettings').mockImplementationOnce(
        () => pendingPromise as any
      )

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      })

      const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' }) as HTMLButtonElement
      fireEvent.click(switchAssigned)

      const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' }) as HTMLButtonElement
      fireEvent.click(saveBtn)

      // Trong lúc pending: Nút đổi sang "Đang lưu..." và bị disabled
      expect(screen.getByText('Đang lưu...')).toBeDefined()
      expect(saveBtn.disabled).toBe(true)
      expect(switchAssigned.disabled).toBe(true)

      // Kết thúc promise
      resolvePromise!({
        cardAssigned: false,
        cardComment: true,
        commentMention: true,
        updatedAt: '2026-11-21T07:40:00.000Z',
      })

      await waitFor(() => {
        expect(screen.getByText('Cập nhật cài đặt thông báo email thành công')).toBeDefined()
        expect(saveBtn.disabled).toBe(true) // Disabled vì đã đồng bộ
        expect(switchAssigned.disabled).toBe(false)
      })
    })

    it('QA-TC-06: Khi API lưu gặp lỗi 500/mất mạng, hiện alert lỗi và GIỮ NGUYÊN bản nháp của user', async () => {
      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: true,
        commentMention: true,
        updatedAt: null,
      })

      vi.spyOn(userProfileApi, 'updateNotificationSettings').mockRejectedValueOnce(
        new Error('Lỗi kết nối mạng, vui lòng thử lại sau.')
      )

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Khi tôi được gán vào thẻ')).toBeDefined()
      })

      const switchAssigned = screen.getByRole('switch', { name: 'Khi tôi được gán vào thẻ' })
      fireEvent.click(switchAssigned)
      expect(switchAssigned.getAttribute('aria-checked')).toBe('false')

      const saveBtn = screen.getByRole('button', { name: 'Lưu thay đổi' })
      fireEvent.click(saveBtn)

      // Chờ thông báo lỗi hiển thị
      await waitFor(() => {
        expect(screen.getByText('Lỗi kết nối mạng, vui lòng thử lại sau.')).toBeDefined()
      })

      // ĐẢM BẢO QUAN TRỌNG: Không làm mất thao tác vừa gạt tắt của người dùng
      expect(switchAssigned.getAttribute('aria-checked')).toBe('false')
      // Cho phép người dùng bấm Lưu lại
      expect((saveBtn as HTMLButtonElement).disabled).toBe(false)
    })

    it('QA-TC-07: Xử lý an toàn khi không thể tải dữ liệu ban đầu từ API', async () => {
      vi.spyOn(userProfileApi, 'getNotificationSettings').mockRejectedValueOnce(
        new Error('Không thể tải cấu hình người dùng.')
      )

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Không thể tải cấu hình người dùng.')).toBeDefined()
      })
    })
  })

  // =========================================================================
  // TEST SUITE 5: TRỢ NĂNG (ACCESSIBILITY & USABILITY)
  // =========================================================================
  describe('Test Suite 5: Trợ năng (Accessibility) & Tương tác', () => {
    it('QA-TC-08: Cho phép click vào nhãn text (Label) để toggle switch', async () => {
      vi.spyOn(userProfileApi, 'getNotificationSettings').mockResolvedValueOnce({
        cardAssigned: true,
        cardComment: true,
        commentMention: true,
        updatedAt: null,
      })

      render(<EmailNotificationSettingsSection />)

      await waitFor(() => {
        expect(screen.getByText('Khi được nhắc tên (@mention)')).toBeDefined()
      })

      const labelMention = screen.getByText('Khi được nhắc tên (@mention)')
      const switchMention = screen.getByRole('switch', { name: 'Khi được nhắc tên (@mention)' })

      expect(switchMention.getAttribute('aria-checked')).toBe('true')

      // Click vào label
      fireEvent.click(labelMention)
      expect(switchMention.getAttribute('aria-checked')).toBe('false')
    })
  })
})

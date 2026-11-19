// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { EmailVerificationBanner } from '../components/EmailVerificationBanner'
import { VerifyEmailPage } from '../components/VerifyEmailPage'
import { emailVerificationApi } from '../services/emailVerificationApi'
import { useAuthStore } from '../stores/useAuthStore'
import * as apiModule from '../../../api'

describe('[QA Independent Acceptance Test] [PBI-044] Xác minh Email (Email Verification)', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    useAuthStore.setState({
      user: {
        id: 'qa-user-1',
        name: 'QA Tester',
        email: 'qa.tester@flowboard.local',
        isEmailVerified: false,
      },
      token: 'qa-valid-bearer-token',
      isAuthenticated: true,
      isLoading: false,
      errorMessage: null,
      errorCode: null,
    })
  })

  afterEach(() => {
    cleanup()
  })

  // =========================================================================
  // PHẦN 1: KIỂM THỬ BANNER NHẮC XÁC MINH EMAIL (EmailVerificationBanner)
  // =========================================================================
  describe('QA Suite 1: EmailVerificationBanner', () => {
    it('QA-TC-01: Hiển thị banner khi người dùng đã đăng nhập và email chưa xác minh (isEmailVerified = false)', () => {
      render(<EmailVerificationBanner />)

      const banner = screen.getByRole('region', { name: /Nhắc nhở xác minh email/i })
      expect(banner).toBeDefined()
      expect(
        screen.getByText(/Email của bạn chưa được xác minh. Vui lòng kiểm tra hộp thư để kích hoạt tài khoản./i)
      ).toBeDefined()
      expect(screen.getByRole('button', { name: /Gửi lại email xác minh/i })).toBeDefined()
    })

    it('QA-TC-02: Ẩn hoàn toàn banner khi tài khoản đã xác minh (isEmailVerified = true)', () => {
      useAuthStore.setState({
        user: {
          id: 'qa-user-1',
          name: 'QA Tester',
          email: 'qa.tester@flowboard.local',
          isEmailVerified: true,
        },
      })

      const { container } = render(<EmailVerificationBanner />)
      expect(container.firstChild).toBeNull()
      expect(screen.queryByRole('region', { name: /Nhắc nhở xác minh email/i })).toBeNull()
    })

    it('QA-TC-03: Ẩn banner khi chưa đăng nhập (user = null)', () => {
      useAuthStore.setState({
        user: null,
        isAuthenticated: false,
      })

      const { container } = render(<EmailVerificationBanner />)
      expect(container.firstChild).toBeNull()
    })

    it('QA-TC-04: Bấm "Gửi lại email xác minh" kích hoạt API resend và hiển thị thông báo thành công', async () => {
      const resendSpy = vi.spyOn(emailVerificationApi, 'resendVerification').mockResolvedValueOnce({
        message: 'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.',
      })

      render(<EmailVerificationBanner />)

      const resendBtn = screen.getByRole('button', { name: /Gửi lại email xác minh/i })
      await act(async () => {
        fireEvent.click(resendBtn)
      })

      expect(resendSpy).toHaveBeenCalledTimes(1)
      expect(
        screen.getByText(
          /Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn./i
        )
      ).toBeDefined()
    })

    it('QA-TC-05: Cơ chế Cooldown 60s - Nút gửi lại bị vô hiệu hóa và đếm ngược sau khi bấm', async () => {
      vi.useFakeTimers()
      try {
        vi.spyOn(emailVerificationApi, 'resendVerification').mockResolvedValueOnce({
          message: 'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.',
        })

        render(<EmailVerificationBanner />)

        const resendBtn = screen.getByRole('button', { name: /Gửi lại email xác minh/i }) as HTMLButtonElement
        await act(async () => {
          fireEvent.click(resendBtn)
        })

        // Sau khi bấm: nút bị disabled và hiển thị đếm ngược 60s
        expect(resendBtn.disabled).toBe(true)
        expect(resendBtn.textContent).toContain('60s')

        // Tua nhanh 30 giây -> còn 30s
        act(() => {
          vi.advanceTimersByTime(30000)
        })
        expect(resendBtn.disabled).toBe(true)
        expect(resendBtn.textContent).toContain('30s')

        // Tua tiếp 30 giây nữa (hết 60s) -> nút mở lại bình thường
        act(() => {
          vi.advanceTimersByTime(30000)
        })
        expect(resendBtn.disabled).toBe(false)
        expect(resendBtn.textContent).toContain('Gửi lại email xác minh')
      } finally {
        vi.useRealTimers()
      }
    })

    it('QA-TC-06: Bắt lỗi 429 Rate Limit khi spam gửi lại và hiển thị cảnh báo từ server', async () => {
      vi.spyOn(emailVerificationApi, 'resendVerification').mockRejectedValueOnce(
        new Error('Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau.')
      )

      render(<EmailVerificationBanner />)

      const resendBtn = screen.getByRole('button', { name: /Gửi lại email xác minh/i })
      await act(async () => {
        fireEvent.click(resendBtn)
      })

      expect(
        screen.getByText(/Bạn đã yêu cầu gửi lại quá nhiều lần. Vui lòng thử lại sau./i)
      ).toBeDefined()
    })
  })

  // =========================================================================
  // PHẦN 2: KIỂM THỬ TRANG XÁC MINH EMAIL (/verify-email)
  // =========================================================================
  describe('QA Suite 2: VerifyEmailPage', () => {
    it('QA-TC-07: Tự động gọi API verify-email khi trang mở có ?token=valid-token', async () => {
      window.history.replaceState(null, '', '/verify-email?token=valid-sha256-token')

      const verifySpy = vi.spyOn(emailVerificationApi, 'verifyEmail').mockResolvedValueOnce({
        verified: true,
        message: 'Xác minh email thành công.',
      })

      render(<VerifyEmailPage />)

      // Kiểm tra trạng thái đang tải
      expect(screen.getByText(/Đang xác minh địa chỉ email của bạn/i)).toBeDefined()

      await waitFor(() => {
        expect(verifySpy).toHaveBeenCalledWith('valid-sha256-token')
      })
    })

    it('QA-TC-08: Hiển thị màn hình thành công khi API trả về 200 OK và cập nhật store isEmailVerified = true', async () => {
      window.history.replaceState(null, '', '/verify-email?token=valid-sha256-token')

      vi.spyOn(emailVerificationApi, 'verifyEmail').mockResolvedValueOnce({
        verified: true,
        message: 'Xác minh email thành công.',
      })

      render(<VerifyEmailPage />)

      await waitFor(() => {
        expect(screen.getByText('Xác minh email thành công!')).toBeDefined()
        expect(
          screen.getByText(/Tài khoản của bạn đã được kích hoạt đầy đủ tính năng trên FlowBoard./i)
        ).toBeDefined()
      })

      // Đồng bộ vào useAuthStore
      expect(useAuthStore.getState().user?.isEmailVerified).toBe(true)

      // Có nút chuyển về trang làm việc
      expect(screen.getByRole('button', { name: /Vào bảng làm việc/i })).toBeDefined()
    })

    it('QA-TC-09: Hiển thị màn hình lỗi khi token đã hết hạn 24 giờ hoặc không hợp lệ (400 Bad Request)', async () => {
      window.history.replaceState(null, '', '/verify-email?token=expired-token')

      vi.spyOn(emailVerificationApi, 'verifyEmail').mockRejectedValueOnce(
        new Error('Token xác minh email không hợp lệ hoặc đã hết hạn.')
      )

      render(<VerifyEmailPage />)

      await waitFor(() => {
        expect(screen.getByText('Xác minh email không thành công')).toBeDefined()
        expect(
          screen.getByText('Token xác minh email không hợp lệ hoặc đã hết hạn.')
        ).toBeDefined()
      })

      // Store không bị cập nhật sai (xanh giả)
      expect(useAuthStore.getState().user?.isEmailVerified).toBe(false)

      // Có nút hoặc form yêu cầu gửi lại
      expect(screen.getByRole('button', { name: /Gửi lại liên kết mới/i })).toBeDefined()
    })

    it('QA-TC-10: Xử lý khi truy cập /verify-email không có tham số ?token', async () => {
      window.history.replaceState(null, '', '/verify-email')

      const verifySpy = vi.spyOn(emailVerificationApi, 'verifyEmail')

      render(<VerifyEmailPage />)

      // Không được gọi API
      expect(verifySpy).not.toHaveBeenCalled()

      // Hiển thị thông báo thiếu token
      expect(screen.getByText('Không tìm thấy mã xác minh hợp lệ.')).toBeDefined()
      expect(screen.getByText('Xác minh email không thành công')).toBeDefined()
    })

    it('QA-TC-11: Người dùng có thể nhập email gửi lại liên kết mới ngay trên màn hình lỗi', async () => {
      window.history.replaceState(null, '', '/verify-email?token=invalid-token')

      vi.spyOn(emailVerificationApi, 'verifyEmail').mockRejectedValueOnce(
        new Error('Token xác minh email không hợp lệ hoặc đã hết hạn.')
      )

      const resendSpy = vi.spyOn(emailVerificationApi, 'resendVerification').mockResolvedValueOnce({
        message: 'Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn.',
      })

      render(<VerifyEmailPage />)

      await waitFor(() => {
        expect(screen.getByText('Xác minh email không thành công')).toBeDefined()
      })

      const emailInput = screen.getByPlaceholderText(/Nhập email của bạn/i)
      fireEvent.change(emailInput, { target: { value: 'user@example.com' } })

      const resendBtn = screen.getByRole('button', { name: /Gửi lại liên kết mới/i })
      await act(async () => {
        fireEvent.click(resendBtn)
      })

      expect(resendSpy).toHaveBeenCalledWith('user@example.com')
      expect(
        screen.getByText(
          /Nếu tài khoản chưa xác minh, chúng tôi đã gửi lại liên kết xác minh đến email của bạn./i
        )
      ).toBeDefined()
    })
  })

  // =========================================================================
  // PHẦN 3: KIỂM THỬ TẦNG GIAO TIẾP API (emailVerificationApi)
  // =========================================================================
  describe('QA Suite 3: emailVerificationApi Client', () => {
    it('QA-TC-12: verifyEmail gửi request POST tới /api/auth/verify-email với { token }', async () => {
      const apiRequestSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: { verified: true },
        message: 'Xác minh email thành công.',
      })

      const result = await emailVerificationApi.verifyEmail('test-token-123')
      expect(apiRequestSpy).toHaveBeenCalledWith(
        '/api/auth/verify-email',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ token: 'test-token-123' }),
        })
      )
      expect(result.verified).toBe(true)
    })

    it('QA-TC-13: resendVerification gửi request POST tới /api/auth/resend-verification', async () => {
      const apiRequestSpy = vi.spyOn(apiModule, 'apiRequest').mockResolvedValueOnce({
        data: null,
        message: 'Đã gửi liên kết.',
      })

      const result = await emailVerificationApi.resendVerification('user@example.com')
      expect(apiRequestSpy).toHaveBeenCalledWith(
        '/api/auth/resend-verification',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ email: 'user@example.com' }),
        })
      )
      expect(result.message).toBe('Đã gửi liên kết.')
    })
  })
})

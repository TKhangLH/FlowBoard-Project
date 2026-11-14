// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RegisterForm } from '../RegisterForm'
import { useAuthStore } from '../../stores/useAuthStore'
import { AUTH_ERROR_CODES } from '../../constants/auth.constants'

describe('[PBI-038] RegisterForm - Kiểm thử BDD theo docs/features/dang_nhap.feature', () => {
  const onSwitchToLogin = vi.fn()
  const onRegisterSuccess = vi.fn()
  const onFeedbackReset = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    useAuthStore.setState({
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,
      errorMessage: null,
      errorCode: null,
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('Scenario 1: Hiển thị 4 trường input ("Tên đầy đủ", "Email", "Mật khẩu", "Xác nhận mật khẩu") và đăng ký thành công', async () => {
    const registerSpy = vi.fn().mockResolvedValue(true)
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
        onFeedbackReset={onFeedbackReset}
      />,
    )

    const fullNameInput = screen.getByLabelText('Tên đầy đủ')
    const emailInput = screen.getByLabelText('Email')
    const passwordInput = screen.getByLabelText('Mật khẩu')
    const confirmPasswordInput = screen.getByLabelText('Xác nhận mật khẩu')
    const submitBtn = screen.getByRole('button', { name: 'Đăng ký' })

    expect(fullNameInput).toBeDefined()
    expect(emailInput).toBeDefined()
    expect(passwordInput).toBeDefined()
    expect(confirmPasswordInput).toBeDefined()
    expect(submitBtn).toBeDefined()

    fireEvent.change(fullNameInput, { target: { value: 'Nguyễn Văn A' } })
    fireEvent.change(emailInput, { target: { value: 'nguyenvana@example.com' } })
    fireEvent.change(passwordInput, { target: { value: 'Matkhau@123' } })
    fireEvent.change(confirmPasswordInput, { target: { value: 'Matkhau@123' } })

    fireEvent.click(submitBtn)

    expect(registerSpy).toHaveBeenCalledTimes(1)
    expect(registerSpy).toHaveBeenCalledWith({
      fullName: 'Nguyễn Văn A',
      email: 'nguyenvana@example.com',
      password: 'Matkhau@123',
      confirmPassword: 'Matkhau@123',
    })

    await vi.waitFor(() => {
      expect(onRegisterSuccess).toHaveBeenCalledTimes(1)
    })
  })

  it('Scenario 3: Hiển thị thông báo lỗi khi Email đã tồn tại và cho phép bấm Đăng nhập ngay', async () => {
    const registerSpy = vi.fn().mockImplementation(async () => {
      useAuthStore.setState({
        errorCode: AUTH_ERROR_CODES.EMAIL_ALREADY_EXISTS,
        errorMessage: 'Email này đã được sử dụng. Bạn có muốn đăng nhập không?',
      })
      return false
    })
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: 'Nguyễn Văn B' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'existing@example.com' } })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'NewPassword@456' } })
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'NewPassword@456' } })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))

    expect(registerSpy).toHaveBeenCalledTimes(1)

    expect(
      await screen.findByText('Email này đã được sử dụng. Bạn có muốn đăng nhập không?'),
    ).toBeDefined()

    const switchBtn = screen.getByRole('button', { name: /Đăng nhập với email này/i })
    expect(switchBtn).toBeDefined()

    fireEvent.click(switchBtn)
    expect(onSwitchToLogin).toHaveBeenCalledWith('existing@example.com')
  })

  it('Scenario 4: Thất bại với Email không hợp lệ (báo lỗi dưới trường Email)', async () => {
    const registerSpy = vi.fn()
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: 'Nguyễn Văn C' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'invalid-email' } })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'ValidPass@789' } })
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'ValidPass@789' } })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))

    expect(await screen.findByText('Vui lòng nhập email hợp lệ.')).toBeDefined()
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('Scenario 5: Thất bại với Mật khẩu yếu (báo lỗi dưới trường Mật khẩu)', async () => {
    const registerSpy = vi.fn()
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: 'Nguyễn Văn D' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nguyenvand@example.com' } })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: '123' } })
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: '123' } })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))

    expect(
      await screen.findByText(
        'Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường, số và ký tự đặc biệt.',
      ),
    ).toBeDefined()
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('Thất bại khi xác nhận mật khẩu không khớp', async () => {
    const registerSpy = vi.fn()
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: 'Nguyễn Văn E' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nguyenvane@example.com' } })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'ValidPass@123' } })
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'Mismatch@456' } })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))

    expect(await screen.findByText('Mật khẩu xác nhận không khớp.')).toBeDefined()
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('Thất bại khi Tên đầy đủ để trống', async () => {
    const registerSpy = vi.fn()
    useAuthStore.setState({ register: registerSpy })

    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    fireEvent.change(screen.getByLabelText('Tên đầy đủ'), { target: { value: '   ' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'valid@example.com' } })
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'ValidPass@123' } })
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu'), { target: { value: 'ValidPass@123' } })

    fireEvent.click(screen.getByRole('button', { name: 'Đăng ký' }))

    expect(await screen.findByText('Vui lòng nhập tên đầy đủ.')).toBeDefined()
    expect(registerSpy).not.toHaveBeenCalled()
  })

  it('Cho phép bật/tắt hiển thị mật khẩu và xác nhận mật khẩu', () => {
    render(
      <RegisterForm
        onRegisterSuccess={onRegisterSuccess}
        onSwitchToLogin={onSwitchToLogin}
      />,
    )

    const passwordInput = screen.getByLabelText('Mật khẩu')
    const togglePasswordBtn = screen.getByLabelText('Hiện mật khẩu')

    expect(passwordInput.getAttribute('type')).toBe('password')
    fireEvent.click(togglePasswordBtn)
    expect(passwordInput.getAttribute('type')).toBe('text')
    fireEvent.click(screen.getByLabelText('Ẩn mật khẩu'))
    expect(passwordInput.getAttribute('type')).toBe('password')

    const confirmPasswordInput = screen.getByLabelText('Xác nhận mật khẩu')
    const toggleConfirmBtn = screen.getByLabelText('Hiện mật khẩu xác nhận')

    expect(confirmPasswordInput.getAttribute('type')).toBe('password')
    fireEvent.click(toggleConfirmBtn)
    expect(confirmPasswordInput.getAttribute('type')).toBe('text')
    fireEvent.click(screen.getByLabelText('Ẩn mật khẩu xác nhận'))
    expect(confirmPasswordInput.getAttribute('type')).toBe('password')
  })
})

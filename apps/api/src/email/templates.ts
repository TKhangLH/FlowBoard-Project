import type { EmailCommand } from './contracts.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** appUrl comes only from validated configuration; commands cannot supply a URL. */
export function renderEmail(command: EmailCommand, appUrl: string) {
  let subject: string;
  let action: string;
  let content: string;
  let path: string;
  let expiry = 'Liên kết có thời hạn. Vui lòng sử dụng trước khi hết hạn.';

  if (command.type === 'reset_password') {
    subject = 'Đặt lại mật khẩu FlowBoard';
    action = 'Đặt lại mật khẩu';
    content = 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu tài khoản FlowBoard của bạn.';
    path = '/reset-password';
  } else if (command.type === 'verify_email') {
    subject = 'Xác minh địa chỉ email FlowBoard';
    action = 'Xác minh email';
    content = 'Vui lòng xác minh địa chỉ email của bạn để kích hoạt đầy đủ tính năng tài khoản FlowBoard.';
    path = '/verify-email';
    expiry = 'Liên kết xác minh có hiệu lực trong vòng 24 giờ. Vui lòng sử dụng trước khi hết hạn.';
  } else {
    const resource = command.scopeType === 'workspace' ? 'Workspace' : 'Board';
    subject = `Lời mời tham gia ${resource} trên FlowBoard`;
    action = 'Chấp nhận lời mời';
    content = `Bạn được mời tham gia ${resource} “${command.boardName}”.${command.role ? ` Vai trò: ${command.role}.` : ''}`;
    path = '/invitations/accept';
  }

  const url = new URL(path, appUrl);
  url.searchParams.set('token', command.token);
  const actionUrl = url.toString();
  const footer = 'FlowBoard — Nếu bạn không yêu cầu email này, vui lòng bỏ qua.';

  return {
    subject,
    actionUrl,
    html: `<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>${subject}</title></head><body><main><h1>${subject}</h1><p>Xin chào,</p><p>${escapeHtml(content)}</p><p><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">${action}</a></p><p>${expiry}</p></main><footer><p>${footer}</p></footer></body></html>`,
    text: `${subject}\n\nXin chào,\n${content}\n\n${action}: ${actionUrl}\n\n${expiry}\n\n${footer}`,
  };
}

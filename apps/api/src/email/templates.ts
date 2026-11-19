import type { EmailCommand } from './contracts.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** appUrl comes only from validated configuration; commands cannot supply a URL. */
export function renderEmail(command: EmailCommand, appUrl: string) {
  const reset = command.type === 'reset_password';
  const resource = command.type === 'invitation' && command.scopeType === 'workspace' ? 'Workspace' : 'Board';
  const subject = reset ? 'Đặt lại mật khẩu FlowBoard' : `Lời mời tham gia ${resource} trên FlowBoard`;
  const action = reset ? 'Đặt lại mật khẩu' : 'Chấp nhận lời mời';
  const content = command.type === 'invitation'
    ? `Bạn được mời tham gia ${resource} “${command.boardName}”.${command.role ? ` Vai trò: ${command.role}.` : ''}` : 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu tài khoản FlowBoard của bạn.';
  const url = new URL(reset ? '/reset-password' : '/invitations/accept', appUrl);
  url.searchParams.set('token', command.token);
  const actionUrl = url.toString();
  const footer = 'FlowBoard — Nếu bạn không yêu cầu email này, vui lòng bỏ qua.';
  const expiry = 'Liên kết có thời hạn. Vui lòng sử dụng trước khi hết hạn.';
  return { subject, actionUrl,
    html: `<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>${subject}</title></head><body><main><h1>${subject}</h1><p>Xin chào,</p><p>${escapeHtml(content)}</p><p><a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:12px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">${action}</a></p><p>${expiry}</p></main><footer><p>${footer}</p></footer></body></html>`,
    text: `${subject}\n\nXin chào,\n${content}\n\n${action}: ${actionUrl}\n\n${expiry}\n\n${footer}`,
  };
}

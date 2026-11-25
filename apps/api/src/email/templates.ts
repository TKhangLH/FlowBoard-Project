import type { EmailCommand } from './contracts.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

/** appUrl comes only from validated configuration; commands cannot supply a URL. */
export function renderEmail(command: EmailCommand, appUrl: string) {
  let subject: string;
  let action: string;
  let content: string;
  let url: URL;
  let expiry: string | null = 'Liên kết có thời hạn. Vui lòng sử dụng trước khi hết hạn.';

  if (command.type === 'reset_password') {
    subject = 'Đặt lại mật khẩu FlowBoard';
    action = 'Đặt lại mật khẩu';
    content = 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu tài khoản FlowBoard của bạn.';
    url = new URL('/reset-password', appUrl);
    url.searchParams.set('token', command.token);
  } else if (command.type === 'verify_email') {
    subject = 'Xác minh địa chỉ email FlowBoard';
    action = 'Xác minh email';
    content = 'Vui lòng xác minh địa chỉ email của bạn để kích hoạt đầy đủ tính năng tài khoản FlowBoard.';
    url = new URL('/verify-email', appUrl);
    url.searchParams.set('token', command.token);
    expiry = 'Liên kết xác minh có hiệu lực trong vòng 10 phút. Vui lòng sử dụng trước khi hết hạn.';
  } else if (command.type === 'invitation') {
    const resource = command.scopeType === 'workspace' ? 'Workspace' : 'Board';
    subject = `Lời mời tham gia ${resource} trên FlowBoard`;
    action = 'Chấp nhận lời mời';
    content = `Bạn được mời tham gia ${resource} “${command.boardName}”.${command.role ? ` Vai trò: ${command.role}.` : ''}`;
    url = new URL('/invitations/accept', appUrl);
    url.searchParams.set('token', command.token);
  } else if (command.type === 'card_assigned') {
    subject = `[FlowBoard] Bạn đã được gán vào thẻ '${command.cardTitle}'`;
    action = 'Xem thẻ';
    content = `${command.actorName} đã gán bạn vào thẻ “${command.cardTitle}” trong Board “${command.boardName}”.`;
    url = new URL(`/boards/${encodeURIComponent(command.boardId)}`, appUrl);
    url.searchParams.set('cardId', command.cardId);
    url.searchParams.set('ref', 'email_notification');
    expiry = null;
  } else if (command.type === 'card_comment') {
    subject = `[FlowBoard] Bình luận mới trên thẻ '${command.cardTitle}'`;
    action = 'Xem thẻ';
    content = `${command.actorName} đã bình luận trên thẻ “${command.cardTitle}” trong Board “${command.boardName}”: “${command.commentContent}”`;
    url = new URL(`/boards/${encodeURIComponent(command.boardId)}`, appUrl);
    url.searchParams.set('cardId', command.cardId);
    url.searchParams.set('ref', 'email_notification');
    expiry = null;
  } else if (command.type === 'card_due_soon') {
    subject = `[FlowBoard] Thẻ '${command.cardTitle}' sắp đến hạn chót`;
    action = 'Xem thẻ';
    content = `Thẻ “${command.cardTitle}” trong Board “${command.boardName}” sắp đến hạn chót vào ngày mai (${command.dueDate}).`;
    url = new URL(`/boards/${encodeURIComponent(command.boardId)}`, appUrl);
    url.searchParams.set('cardId', command.cardId);
    url.searchParams.set('ref', 'email_notification');
    expiry = null;
  } else {
    subject = `[FlowBoard] ${command.actorName} đã nhắc đến bạn trong thẻ '${command.cardTitle}'`;
    action = 'Xem thẻ';
    content = `${command.actorName} đã nhắc đến bạn trong bình luận trên thẻ “${command.cardTitle}” trong Board “${command.boardName}”: “${command.commentContent}”`;
    url = new URL(`/boards/${encodeURIComponent(command.boardId)}`, appUrl);
    url.searchParams.set('cardId', command.cardId);
    url.searchParams.set('ref', 'email_notification');
    expiry = null;
  }

  const actionUrl = url.toString();
  const footer = 'FlowBoard — Nếu bạn không yêu cầu email này, vui lòng bỏ qua.';
  const expiryHtml = expiry ? `<p>${escapeHtml(expiry)}</p>` : '';
  const expiryText = expiry ? `\n\n${expiry}` : '';

  return {
    subject,
    actionUrl,
    html: `<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>${escapeHtml(subject)}</title></head><body><main><h1>${escapeHtml(subject)}</h1><p>Xin chào,</p><p>${escapeHtml(content)}</p><p><a href="${escapeHtml(actionUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 20px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">${escapeHtml(action)}</a></p>${expiryHtml}</main><footer><p>${footer}</p></footer></body></html>`,
    text: `${subject}\n\nXin chào,\n${content}\n\n${action}: ${actionUrl}${expiryText}\n\n${footer}`,
  };
}

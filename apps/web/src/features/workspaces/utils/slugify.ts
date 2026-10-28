/**
 * Chuyển đổi Tên Workspace (tiếng Việt có dấu) thành slug chuẩn URL
 * Khớp đúng biểu thức chính quy của Backend Fastify: /^[a-z0-9]+(?:-[a-z0-9]+)*$/
 * Ví dụ: "Dự án Agile" -> "du-an-agile"
 */
export function generateSlug(text: string): string {
  const slug = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Bỏ dấu tiếng Việt
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-z0-9\s-]/g, '') // Bỏ ký tự đặc biệt
    .trim()
    .replace(/[\s_]+/g, '-') // Đổi khoảng trắng thành gạch ngang
    .replace(/-+/g, '-') // Xóa gạch ngang lặp lại
    .replace(/^-+|-+$/g, '') // Xóa gạch ngang ở đầu và cuối

  return slug || `workspace-${Date.now()}`
}

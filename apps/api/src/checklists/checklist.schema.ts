import { z } from 'zod';

export const cardChecklistsParamsSchema = z.object({
  cardId: z.string().uuid('ID thẻ không hợp lệ.'),
}).strict();

export const createChecklistBodySchema = z.object({
  title: z.string().trim().min(1, 'Tiêu đề không được để trống.').max(255, 'Tiêu đề không vượt quá 255 ký tự.'),
}).strict();

export const checklistIdParamSchema = z.object({
  id: z.string().uuid('ID danh sách kiểm tra không hợp lệ.'),
}).strict();

export const updateChecklistBodySchema = z.object({
  title: z.string().trim().min(1, 'Tiêu đề không được để trống.').max(255, 'Tiêu đề không vượt quá 255 ký tự.'),
}).strict();

export const createChecklistItemParamsSchema = z.object({
  checklistId: z.string().uuid('ID danh sách kiểm tra không hợp lệ.'),
}).strict();

export const createChecklistItemBodySchema = z.object({
  content: z.string().trim().min(1, 'Nội dung mục không được để trống.').max(500, 'Nội dung không vượt quá 500 ký tự.'),
}).strict();

export const checklistItemIdParamSchema = z.object({
  id: z.string().uuid('ID mục kiểm tra không hợp lệ.'),
}).strict();

export const updateChecklistItemBodySchema = z.object({
  isCompleted: z.boolean().optional(),
  content: z.string().trim().min(1, 'Nội dung mục không được để trống.').max(500, 'Nội dung không vượt quá 500 ký tự.').optional(),
}).strict().refine(
  data => data.isCompleted !== undefined || data.content !== undefined,
  { message: 'Cần cung cấp ít nhất một trường để cập nhật (isCompleted hoặc content).' },
);

export type CardChecklistsParams = z.infer<typeof cardChecklistsParamsSchema>;
export type CreateChecklistBody = z.infer<typeof createChecklistBodySchema>;
export type ChecklistIdParam = z.infer<typeof checklistIdParamSchema>;
export type UpdateChecklistBody = z.infer<typeof updateChecklistBodySchema>;
export type CreateChecklistItemParams = z.infer<typeof createChecklistItemParamsSchema>;
export type CreateChecklistItemBody = z.infer<typeof createChecklistItemBodySchema>;
export type ChecklistItemIdParam = z.infer<typeof checklistItemIdParamSchema>;
export type UpdateChecklistItemBody = z.infer<typeof updateChecklistItemBodySchema>;

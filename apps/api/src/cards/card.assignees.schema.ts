import { z } from 'zod';

export const boardAssignableMembersParamsSchema = z.object({
  boardId: z.string().uuid('ID bảng không hợp lệ.'),
}).strict();

export const cardAssigneeParamsSchema = z.object({
  id: z.string().uuid('ID thẻ không hợp lệ.'),
}).strict();

export const cardUnassignParamsSchema = z.object({
  id: z.string().uuid('ID thẻ không hợp lệ.'),
  userId: z.string().uuid('ID người dùng không hợp lệ.'),
}).strict();

export const cardAssigneesBodySchema = z.object({
  userIds: z.array(z.string().uuid('ID người dùng không hợp lệ.'))
    .min(1, 'Danh sách người dùng không được rỗng.'),
}).strict().transform(data => ({
  userIds: Array.from(new Set(data.userIds)),
}));

export type BoardAssignableMembersParams = z.infer<typeof boardAssignableMembersParamsSchema>;
export type CardAssigneeParams = z.infer<typeof cardAssigneeParamsSchema>;
export type CardUnassignParams = z.infer<typeof cardUnassignParamsSchema>;
export type CardAssigneesBody = z.infer<typeof cardAssigneesBodySchema>;

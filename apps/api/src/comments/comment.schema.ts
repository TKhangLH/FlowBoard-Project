import { z } from 'zod';

export const cardCommentsParamsSchema = z.object({
  cardId: z.string().uuid('ID thẻ không hợp lệ.'),
}).strict();

export const createCommentBodySchema = z.object({
  content: z.string().trim().min(1, 'Nội dung bình luận không được để trống.').max(2000, 'Nội dung bình luận không vượt quá 2000 ký tự.'),
}).strict();

export const commentIdParamSchema = z.object({
  id: z.string().uuid('ID bình luận không hợp lệ.'),
}).strict();

export const updateCommentBodySchema = z.object({
  content: z.string().trim().min(1, 'Nội dung bình luận không được để trống.').max(2000, 'Nội dung bình luận không vượt quá 2000 ký tự.'),
}).strict();

export type CardCommentsParams = z.infer<typeof cardCommentsParamsSchema>;
export type CreateCommentBody = z.infer<typeof createCommentBodySchema>;
export type CommentIdParam = z.infer<typeof commentIdParamSchema>;
export type UpdateCommentBody = z.infer<typeof updateCommentBodySchema>;

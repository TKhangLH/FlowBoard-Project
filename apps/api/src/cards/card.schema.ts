import { z } from 'zod';

// User-approved provisional limits; length is UTF-16 code units after trim.
export const CARD_TITLE_MAX_LENGTH = 255;
export const CARD_MAX_LIMIT = 500;
const uuid = z.string().uuid().transform(value => value.toLowerCase());

export const cardTitleSchema = z.string().superRefine((value, ctx) => {
  const title = value.trim();
  if (!title.length) {
    ctx.addIssue({ code: 'custom', message: value.length === 0
      ? 'Tiêu đề thẻ không được để trống'
      : 'Tiêu đề thẻ không được để trống hoặc chỉ chứa khoảng trắng' });
  } else if (title.length > CARD_TITLE_MAX_LENGTH) {
    ctx.addIssue({ code: 'custom', message: `Tiêu đề thẻ quá dài, tối đa ${CARD_TITLE_MAX_LENGTH} ký tự` });
  }
}).transform(value => value.trim());

export const cardCreateParamsSchema = z.object({ boardId: uuid, listId: uuid }).strict();
export const cardCreateBodySchema = z.object({ title: cardTitleSchema }).strict();
export const cardCreateInputSchema = cardCreateParamsSchema.extend({ title: cardTitleSchema }).strict();
export type CreateCardInput = z.infer<typeof cardCreateInputSchema>;

export const cardIdParamSchema = z.object({ id: uuid }).strict();
export const cardUpdateBodySchema = z.object({ title: cardTitleSchema }).strict();
export const cardUpdateInputSchema = cardIdParamSchema.extend({ title: cardTitleSchema }).strict();
export type UpdateCardInput = z.infer<typeof cardUpdateInputSchema>;

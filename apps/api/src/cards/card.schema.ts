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
export const cardCreateBodySchema = z.object({ title: cardTitleSchema, dueDate: z.iso.datetime({ offset: true }).optional() }).strict();
export const cardCreateInputSchema = cardCreateParamsSchema.extend(cardCreateBodySchema.shape).strict();
export type CreateCardInput = z.infer<typeof cardCreateInputSchema>;

export const cardIdParamSchema = z.object({ id: uuid }).strict();
export const cardCopyBodySchema = cardCreateInputSchema.omit({ dueDate: true }).extend({
  index: z.number().int().min(0).max(CARD_MAX_LIMIT),
  keepComments: z.boolean().default(false),
}).strict();
export const cardCopyInputSchema = cardCopyBodySchema.extend({ id: uuid }).strict();
export const cardUpdateTitleBodySchema = z.object({ title: cardTitleSchema }).strict();
export const cardUpdateDescriptionBodySchema = z.object({ description: z.string().max(10_000) }).strict();
export const cardUpdateBodySchema = z.union([cardUpdateTitleBodySchema, cardUpdateDescriptionBodySchema]);
export const cardUpdateInputSchema = cardIdParamSchema.extend({ title: cardTitleSchema }).strict();
export const cardUpdateDescriptionInputSchema = cardIdParamSchema.extend({
  description: z.string().max(10_000),
}).strict();
export type UpdateCardInput = z.infer<typeof cardUpdateInputSchema>;

export const cardMoveBodySchema = z
  .object({
    targetListId: uuid.optional(),
    listId: uuid.optional(),
    position: z.string().trim().min(1).nullable().optional(),
    nextKey: z.string().trim().min(1).nullable().optional(),
    prevKey: z.string().trim().min(1).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const listId = data.targetListId ?? data.listId;
    if (!listId) {
      ctx.addIssue({
        code: 'custom',
        message: 'targetListId hoặc listId là bắt buộc',
        path: ['targetListId'],
      });
    }
    if (data.prevKey && data.nextKey && data.prevKey === data.nextKey) {
      ctx.addIssue({
        code: 'custom',
        message: 'prevKey và nextKey không được trùng nhau',
        path: ['nextKey'],
      });
    }
  });

export const cardMoveParamsSchema = z.object({ id: uuid }).strict();

export const cardMoveInputSchema = z
  .object({
    id: uuid,
    targetListId: uuid.optional(),
    listId: uuid.optional(),
    position: z.string().trim().min(1).nullable().optional(),
    nextKey: z.string().trim().min(1).nullable().optional(),
    prevKey: z.string().trim().min(1).nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const listId = data.targetListId ?? data.listId;
    if (!listId) {
      ctx.addIssue({
        code: 'custom',
        message: 'targetListId hoặc listId là bắt buộc',
        path: ['targetListId'],
      });
    }
    if (data.prevKey && data.nextKey && data.prevKey === data.nextKey) {
      ctx.addIssue({
        code: 'custom',
        message: 'prevKey và nextKey không được trùng nhau',
        path: ['nextKey'],
      });
    }
  });
export type MoveCardInput = z.infer<typeof cardMoveInputSchema>;

// --- PBI-017: Hạn chót (Due date) cho thẻ ---
export const cardDueDateBodySchema = z.object({
  dueDate: z.string().superRefine((val, ctx) => {
    const timestamp = Date.parse(val);
    if (isNaN(timestamp)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Định dạng ngày giờ không hợp lệ',
      });
    }
  }).nullable(),
}).strict();
export type UpdateCardDueDateInput = z.infer<typeof cardDueDateBodySchema>;

// --- PBI-035: Lưu trữ (Archive) / Khôi phục (Restore) thẻ ---
export const cardArchiveBodySchema = z.object({
  isArchived: z.boolean().default(true),
}).strict();
export type ArchiveCardInput = z.infer<typeof cardArchiveBodySchema>;

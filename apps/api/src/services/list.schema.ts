import { z } from 'zod';

// Provisional team-review defaults, not PO-approved product limits.
export const LIST_TITLE_MAX_LENGTH = 255;
export const LIST_NAME_MAX_LENGTH = 255;
export const LISTS_PER_BOARD_LIMIT = 50;

export const listTitleSchema = z.string().trim().min(1).max(LIST_TITLE_MAX_LENGTH);
export const listBoardParamsSchema = z.object({ boardId: z.string().uuid() }).strict();
export const listParamsSchema = listBoardParamsSchema.extend({ listId: z.string().uuid() }).strict();
export const listWriteBodySchema = z.object({ title: listTitleSchema }).strict();
export const listDeleteBodySchema = z.object({
  confirmDeleteCards: z.boolean().default(false),
}).strict();
export const listArchiveBodySchema = z.object({
  isArchived: z.boolean().default(true),
}).strict();

export const createListInputSchema = listBoardParamsSchema.extend({ title: listTitleSchema }).strict();
export const updateListInputSchema = listParamsSchema.extend({ title: listTitleSchema }).strict();
export const deleteListInputSchema = listParamsSchema.extend({
  confirmDeleteCards: z.boolean().default(false),
}).strict();

export const listNameSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim();
  if (!trimmed.length) {
    ctx.addIssue({
      code: 'custom',
      message: 'Tên cột không được để trống hoặc chỉ chứa khoảng trắng',
    });
  } else if (trimmed.length > LIST_NAME_MAX_LENGTH) {
    ctx.addIssue({
      code: 'custom',
      message: `Tên danh sách quá dài, tối đa ${LIST_NAME_MAX_LENGTH} ký tự`,
    });
  }
}).transform(value => value.trim());

export const listInlineEditBodySchema = z.object({
  title: z.unknown().optional(),
  name: z.unknown().optional(),
}).strict().superRefine((data, ctx) => {
  const raw = data.title ?? data.name;
  if (raw === undefined || raw === null || typeof raw !== 'string') {
    ctx.addIssue({
      code: 'custom',
      message: 'Tên cột không được để trống hoặc chỉ chứa khoảng trắng',
      path: ['title'],
    });
    return;
  }
  const trimmed = raw.trim();
  if (!trimmed.length) {
    ctx.addIssue({
      code: 'custom',
      message: 'Tên cột không được để trống hoặc chỉ chứa khoảng trắng',
      path: ['title'],
    });
  } else if (trimmed.length > LIST_NAME_MAX_LENGTH) {
    ctx.addIssue({
      code: 'custom',
      message: `Tên danh sách quá dài, tối đa ${LIST_NAME_MAX_LENGTH} ký tự`,
      path: ['title'],
    });
  }
}).transform(data => {
  const raw = (data.title ?? data.name) as string;
  return { title: raw.trim() };
});

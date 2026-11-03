import { z } from 'zod';

export const LABEL_NAME_MAX_LENGTH = 50;

const uuid = z.string().uuid().transform(value => value.toLowerCase());

export const labelNameSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Tên nhãn không được để trống hoặc chỉ chứa khoảng trắng',
    });
  } else if (trimmed.length > LABEL_NAME_MAX_LENGTH) {
    ctx.addIssue({
      code: 'custom',
      message: `Tên nhãn quá dài, tối đa ${LABEL_NAME_MAX_LENGTH} ký tự`,
    });
  }
}).transform(value => value.trim());

export const labelColorSchema = z.string().min(1, 'Màu sắc không được để trống').transform(value => value.trim());

export const createLabelSchema = z.object({
  name: labelNameSchema,
  color: labelColorSchema,
}).strict();

export const updateLabelSchema = z.object({
  name: labelNameSchema.optional(),
  color: labelColorSchema.optional(),
}).refine(data => data.name !== undefined || data.color !== undefined, {
  message: 'Cần cung cấp ít nhất một trường để cập nhật',
}).strict();

export const assignLabelSchema = z.object({
  labelId: uuid,
}).strict();

export const boardIdParamSchema = z.object({
  boardId: uuid,
}).strict();

export const labelIdParamSchema = z.object({
  labelId: uuid,
}).strict();

export const boardLabelParamsSchema = z.object({
  boardId: uuid,
  labelId: uuid,
}).strict();

export const cardIdParamSchema = z.object({
  cardId: uuid,
}).strict();

export const cardLabelParamsSchema = z.object({
  cardId: uuid,
  labelId: uuid,
}).strict();

export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;
export type AssignLabelInput = z.infer<typeof assignLabelSchema>;


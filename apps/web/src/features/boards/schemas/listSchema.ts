import { z } from 'zod'
import { LIST_NAME_MAX_LENGTH, LIST_ERROR_MESSAGES } from '../constants/board.constants'

export const createListSchema = z.object({
  title: z
    .string({
      error: () => ({ message: LIST_ERROR_MESSAGES.EMPTY_NAME }),
    })
    .refine((val) => val.trim().length > 0, {
      message: LIST_ERROR_MESSAGES.EMPTY_NAME,
    })
    .refine((val) => val.trim().length <= LIST_NAME_MAX_LENGTH, {
      message: LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH),
    }),
  boardId: z.string().min(1, 'Board ID không được để trống'),
})

export const renameListSchema = z.object({
  title: z
    .string({
      error: () => ({ message: LIST_ERROR_MESSAGES.RENAME_EMPTY }),
    })
    .refine((val) => val.trim().length > 0, {
      message: LIST_ERROR_MESSAGES.RENAME_EMPTY,
    })
    .refine((val) => val.trim().length <= LIST_NAME_MAX_LENGTH, {
      message: LIST_ERROR_MESSAGES.NAME_TOO_LONG(LIST_NAME_MAX_LENGTH),
    }),
  boardId: z.string().min(1, 'Board ID không được để trống'),
  listId: z.string().min(1, 'List ID không được để trống'),
})

export type CreateListSchemaType = z.infer<typeof createListSchema>
export type RenameListSchemaType = z.infer<typeof renameListSchema>


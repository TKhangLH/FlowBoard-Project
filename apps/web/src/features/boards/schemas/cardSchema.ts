import { z } from 'zod'
import { CARD_TITLE_MAX_LENGTH, CARD_ERROR_MESSAGES } from '../constants/board.constants'
import { serverPositionSchema } from '../dnd/position'

export const cardTitleSchema = z
  .string({
    error: () => ({ message: CARD_ERROR_MESSAGES.EMPTY_TITLE }),
  })
  .superRefine((val, ctx) => {
    if (val.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: CARD_ERROR_MESSAGES.EMPTY_TITLE,
      })
      return
    }

    const trimmed = val.trim()
    if (trimmed.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: CARD_ERROR_MESSAGES.WHITESPACE_ONLY_TITLE,
      })
      return
    }

    if (trimmed.length > CARD_TITLE_MAX_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        message: CARD_ERROR_MESSAGES.TITLE_TOO_LONG(CARD_TITLE_MAX_LENGTH),
      })
    }
  })
  .transform((val) => val.trim())

export const createCardSchema = z.object({
  title: cardTitleSchema,
  boardId: z.string().trim().min(1, 'Board ID không được để trống'),
  listId: z.string().trim().min(1, 'List ID không được để trống'),
})

export const updateCardTitleSchema = z.object({
  boardId: z.string().trim().min(1, 'Board ID không được để trống'),
  cardId: z.string().trim().min(1, 'Card ID không được để trống'),
  title: cardTitleSchema,
})

export type CreateCardSchemaType = z.infer<typeof createCardSchema>
export type UpdateCardTitleSchemaType = z.infer<typeof updateCardTitleSchema>

// Legacy callers may omit dueDate, but identity, title and order are mandatory.
export const renameCardResponseSchema = z.object({ data: z.object({
  id: z.string().min(1), listId: z.string().min(1), title: cardTitleSchema,
  position: serverPositionSchema, dueDate: z.iso.datetime().nullable().optional(),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}) })

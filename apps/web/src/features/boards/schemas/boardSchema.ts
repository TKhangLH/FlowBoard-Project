import { z } from 'zod'
import { BOARD_NAME_MAX_LENGTH, BOARD_ERROR_MESSAGES } from '../constants/board.constants'

export const createBoardSchema = z.object({
  name: z
    .string({
      error: () => ({ message: BOARD_ERROR_MESSAGES.EMPTY_NAME }),
    })
    .refine((val) => val.trim().length > 0, {
      message: BOARD_ERROR_MESSAGES.EMPTY_NAME,
    })
    .refine((val) => val.trim().length <= BOARD_NAME_MAX_LENGTH, {
      message: BOARD_ERROR_MESSAGES.NAME_TOO_LONG(BOARD_NAME_MAX_LENGTH),
    }),
  workspaceId: z.string().min(1, 'Workspace ID không được để trống'),
  description: z.string().optional(),
})

export type CreateBoardSchemaType = z.infer<typeof createBoardSchema>


import { z } from 'zod'

// Bám sát kịch bản BDD docs/features/workspace.feature và regex Backend Fastify
export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Tên Workspace không được để trống')
    .regex(/^[a-zA-Z0-9\s_À-ỹ]+$/, 'Tên Workspace không được chứa ký tự đặc biệt'),
  description: z.string().trim().optional(),
})

export type CreateWorkspaceFormValues = z.infer<typeof createWorkspaceSchema>

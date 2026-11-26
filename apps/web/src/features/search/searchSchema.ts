import { z } from 'zod'

export const normalizeSearchQuery = (value: string) => value.trim().normalize('NFC')
export const searchQuerySchema = z.string().max(1000).transform(normalizeSearchQuery)
  .refine(value => !value.includes('\0') && [...value].length >= 2 && [...value].length <= 100)
export const searchInputSchema = z.object({
  q: searchQuerySchema,
  type: z.enum(['all', 'board', 'card']).default('all'),
  boardId: z.string().uuid().optional(),
  page: z.number().int().min(1).max(2147483647).default(1),
  limit: z.number().int().min(1).max(50).default(20),
}).strict().refine(value => (value.page - 1) * value.limit <= 2147483647)
const context = { id: z.string().uuid(), boardId: z.string().uuid(), boardName: z.string(),
  descriptionSnippet: z.string().nullable() }
export const searchItemSchema = z.discriminatedUnion('type', [
  z.object({ ...context, type: z.literal('board'), name: z.string(), listId: z.null(), listName: z.null() }),
  z.object({ ...context, type: z.literal('card'), title: z.string(), listId: z.string().uuid(), listName: z.string() }),
])
export const searchResponseSchema = z.object({ data: z.object({
  items: z.array(searchItemSchema),
  pagination: z.object({ page: z.number().int().positive(), limit: z.number().int().min(1).max(50),
    total: z.number().int().nonnegative(), totalPages: z.number().int().nonnegative() }),
}) })
export type SearchItem = z.infer<typeof searchItemSchema>
export type SearchInput = z.infer<typeof searchInputSchema>
export type SearchResult = z.infer<typeof searchResponseSchema>['data']
export type SearchAdapter = (input: SearchInput, signal: AbortSignal) => Promise<SearchResult>
export const searchItemKey = (item: SearchItem) => `${item.type}:${item.id}`

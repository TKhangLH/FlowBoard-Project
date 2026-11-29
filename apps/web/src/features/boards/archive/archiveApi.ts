import { z } from 'zod'
import { ApiError } from '../../../api'
import { tableCardSchema, tableRequest } from '../table/tableApi'
import type { BoardList } from '../types/board.types'

const archivedListSchema = z.object({ id: z.string().uuid(), title: z.string(), boardId: z.string().uuid(), updatedAt: z.iso.datetime({ offset: true }).optional() })
const archivedCardSchema = z.object({ id: z.string().uuid(), title: z.string(), listId: z.string().uuid(), listTitle: z.string(), isArchived: z.boolean().optional(), updatedAt: z.iso.datetime({ offset: true }).optional() })
const archivedItemsSchema = z.object({
  cards: z.array(archivedCardSchema),
  lists: z.array(archivedListSchema),
}).transform(({ cards, lists }) => {
  const archivedListIds = new Set(lists.map(list => list.id))
  return {
    lists,
    // The catalog includes cards that are only hidden because their parent list is archived.
    cards: cards.map(card => ({
      ...card,
      isArchived: card.isArchived ?? !archivedListIds.has(card.listId),
    })),
  }
})
const archivedSchema = z.object({ data: archivedItemsSchema })
export type ArchivedItems = z.infer<typeof archivedSchema>['data']
const activePageSchema = z.object({ data: z.object({
  cards: z.array(tableCardSchema),
  lists: z.array(z.object({ id: z.string().uuid(), title: z.string(), position: z.number() })),
  nextOffset: z.number().int().nonnegative().nullable(),
}) })

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) throw new ApiError('Phản hồi lưu trữ từ máy chủ không hợp lệ.', 502, 'INVALID_RESPONSE')
  return result.data
}

export async function readArchived(boardId: string, signal?: AbortSignal) {
  return parse(archivedSchema, await tableRequest(`/api/boards/${encodeURIComponent(boardId)}/archived`, { method: 'GET', signal })).data
}

/** groupBy=list supplies the authoritative catalog, including empty Lists. */
export async function readActiveBoard(boardId: string, request = tableRequest): Promise<BoardList[]> {
  const cards = new Map<string, z.infer<typeof tableCardSchema>>()
  let lists: z.infer<typeof activePageSchema>['data']['lists'] = []
  let offset: number | null = 0
  const seen = new Set<number>()
  while (offset !== null) {
    if (seen.has(offset)) throw new ApiError('Phân trang thẻ không hợp lệ.', 502, 'INVALID_RESPONSE')
    seen.add(offset)
    const page: z.infer<typeof activePageSchema>['data'] = parse(activePageSchema, await request(
      `/api/boards/${encodeURIComponent(boardId)}/cards?archived=false&groupBy=list&includeDescription=true&limit=100&offset=${offset}`,
      { method: 'GET' },
    )).data
    lists = page.lists
    page.cards.forEach(card => cards.set(card.id, card))
    offset = page.nextOffset
  }
  return lists.map(list => ({ id: list.id, title: list.title, cards: [...cards.values()]
    .filter(card => card.listId === list.id).map(card => ({
      id: card.id, title: card.title, position: card.position, dueDate: card.dueDate,
      description: card.description,
      coverAttachment: card.coverAttachment ?? null,
      ...(card.coverColor !== undefined && { coverColor: card.coverColor }),
      labelIds: card.labels.map(label => label.id),
      assignees: card.assignees.map(person => ({
        id: person.userId, fullName: person.fullName, email: '', avatarUrl: person.avatarUrl ?? null,
        initials: person.fullName.split(/\s+/).map(part => part[0]).join('').slice(-2).toUpperCase(),
      })),
    })) }))
}

export async function patchArchived(boardId: string, kind: 'card' | 'list', id: string, archived: boolean) {
  const action = archived ? 'archive' : 'restore'
  const path = kind === 'card' ? `/api/cards/${encodeURIComponent(id)}/${action}`
    : `/api/boards/${encodeURIComponent(boardId)}/lists/${encodeURIComponent(id)}/${action}`
  // Card restore with {} would select the schema's default true. List restore accepts only {}.
  const response = await tableRequest(path, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(kind === 'list' && !archived ? {} : { isArchived: archived }),
  })
  const itemSchema = z.object({ id: z.literal(id), isArchived: z.literal(archived) })
  const result = z.object({ data: kind === 'list'
    ? itemSchema.extend({ boardId: z.literal(boardId) })
    : itemSchema.extend({ listId: z.string().uuid() }),
  }).safeParse(response)
  // HTTP success has already confirmed the write. Even an invalid DTO must
  // proceed to authoritative GETs, never invite a second PATCH as a read retry.
  return result.success ? result.data.data : null
}

export async function deleteArchivedCard(id: string) {
  const signal = AbortSignal.timeout(15_000)
  try {
    await tableRequest(`/api/cards/${encodeURIComponent(id)}`, { method: 'DELETE', signal })
  } catch (error) {
    if (signal.aborted) throw signal.reason
    throw error
  }
}

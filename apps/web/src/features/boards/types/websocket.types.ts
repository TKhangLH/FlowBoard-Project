import type { BoardCardItem, BoardList } from './board.types'

export type WsEventType =
  | 'card:created'
  | 'card:updated'
  | 'card:moved'
  | 'card:due_date_updated'
  | 'card:archived'
  | 'card:restored'
  | 'card:deleted'
  | 'list:created'
  | 'list:updated'
  | 'list:archived'
  | 'list:restored'
  | 'list:moved'
  | 'list:deleted'
  | 'comment:created'
  | 'comment:updated'
  | 'comment:deleted'
  | 'member:role_updated'
  | 'member:removed'

export interface CardMovedPayload {
  boardId?: string
  card?: BoardCardItem
  cardId?: string
  sourceListId?: string
  fromListId?: string
  targetListId?: string
  toListId?: string
  newPosition?: number
  position?: string
}

export interface CardUpdatedPayload {
  boardId?: string
  card?: BoardCardItem
  cardId?: string
  updates?: Partial<BoardCardItem>
}

export interface CardCreatedPayload {
  boardId?: string
  card: BoardCardItem
  listId?: string
}

export interface CardDeletedPayload {
  boardId?: string
  cardId: string
  listId?: string
}

export interface ListCreatedPayload {
  boardId?: string
  list: BoardList
}

export interface ListUpdatedPayload {
  boardId?: string
  list?: BoardList
  listId?: string
  title?: string
}

export interface ListMovedPayload {
  boardId?: string
  listId?: string
  newPosition?: number
}

export interface ListDeletedPayload {
  boardId?: string
  listId: string
}

export interface CommentCreatedPayload {
  boardId?: string
  cardId: string
  comment: {
    id: string
    content: string
    authorId: string
    authorName?: string
    createdAt: string
  }
}

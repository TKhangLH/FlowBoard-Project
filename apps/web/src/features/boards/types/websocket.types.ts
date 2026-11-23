import type { BoardCardItem, BoardList } from './board.types'

export type WsEventType =
  | 'card:created'
  | 'card:updated'
  | 'card:moved'
  | 'card:deleted'
  | 'list:created'
  | 'list:updated'
  | 'list:moved'
  | 'list:deleted'
  | 'comment:created'

export interface CardMovedPayload {
  boardId: string
  cardId: string
  sourceListId: string
  targetListId: string
  newPosition?: number
  position?: string
}

export interface CardUpdatedPayload {
  boardId: string
  cardId: string
  updates: Partial<BoardCardItem>
}

export interface CardCreatedPayload {
  boardId: string
  listId: string
  card: BoardCardItem
}

export interface CardDeletedPayload {
  boardId: string
  cardId: string
  listId: string
}

export interface ListCreatedPayload {
  boardId: string
  list: BoardList
}

export interface ListUpdatedPayload {
  boardId: string
  listId: string
  title: string
}

export interface ListMovedPayload {
  boardId: string
  listId: string
  newPosition: number
}

export interface ListDeletedPayload {
  boardId: string
  listId: string
}

export interface CommentCreatedPayload {
  boardId: string
  cardId: string
  comment: {
    id: string
    content: string
    authorId: string
    authorName?: string
    createdAt: string
  }
}

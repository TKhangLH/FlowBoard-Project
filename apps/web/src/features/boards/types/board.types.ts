export type BoardRole = 'Admin' | 'Member' | 'Observer'

export interface BoardCardItem {
  id: string
  title: string
  /** undefined: not loaded; null or an empty string: no description. */
  description?: string | null
}

export interface BoardList {
  id: string
  title: string
  cards: BoardCardItem[]
}

export interface Board {
  id: string
  name: string
  workspaceId: string
  role?: BoardRole
  description?: string
  createdAt?: string
  lists: BoardList[]
}

export interface CreateBoardInput {
  name: string
  workspaceId: string
  description?: string
}

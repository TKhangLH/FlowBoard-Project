export type BoardRole = 'Admin' | 'Member' | 'Observer'

export interface BoardCardItem {
  id: string
  title: string
  labelIds?: string[]
  dueDate?: string | null
  dueDateUnsaved?: boolean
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
  labels?: BoardLabel[]
  labelsUnsaved?: boolean
}

export interface BoardLabel {
  id: string
  name: string
  color: 'red' | 'orange' | 'green' | 'blue' | 'purple' | 'gray'
}

export interface CreateBoardInput {
  name: string
  workspaceId: string
  description?: string
}

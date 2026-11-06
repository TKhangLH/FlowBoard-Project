export type BoardRole = 'Admin' | 'Member' | 'Observer'

export interface BoardCardItem {
  id: string
  title: string
  assignees?: CardAssignee[]
}

export interface CardAssignee {
  id: string
  fullName: string
  email: string
  avatarUrl: string | null
  initials: string
}

export interface AssignableMember extends CardAssignee {
  role: string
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

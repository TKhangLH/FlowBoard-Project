import type { Attachment } from '../attachments/attachment'

export type BoardRole = 'Admin' | 'Member' | 'Observer'

export interface BoardCardItem {
  id: string
  title: string
  /** undefined: not loaded; null or an empty string: no description. */
  description?: string | null
  /** Opaque ordering key returned by the Card API; absent on legacy/local Cards. */
  position?: string
  labelIds?: string[]
  dueDate?: string | null
  dueDateUnsaved?: boolean
  assignees?: CardAssignee[]
  /** Included in Board card-list responses; never fetched per card in views. */
  coverAttachment?: Attachment | null
  isArchived?: boolean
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
  isArchived?: boolean
}

export interface Board {
  id: string
  name: string
  workspaceId: string
  role?: BoardRole
  description?: string
  createdAt?: string
  isArchived?: boolean
  lists: BoardList[]
  labels?: BoardLabel[]
  labelsUnsaved?: boolean
}

export interface ArchivedBoard {
  id: string
  workspaceId: string
  name: string
  description: string | null
  isArchived: boolean
  role?: BoardRole
  createdAt: string
  updatedAt: string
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

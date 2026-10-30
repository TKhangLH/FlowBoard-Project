import type { BoardAction, BoardRole } from '../types/boardPermission.types'
export const BOARD_ROLES = ['ADMIN', 'MEMBER', 'OBSERVER'] as const satisfies readonly BoardRole[]
export const BOARD_ACTIONS = [
  'board:view',
  'board:delete',
  'member:add',
  'member:remove',
  'member:updateRole',
  'list:create',
  'list:update',
  'list:delete',
  'card:create',
  'card:update',
  'card:delete',
] as const satisfies readonly BoardAction[]

const CONTENT_ACTIONS: readonly BoardAction[] = [
  'list:create',
  'list:update',
  'list:delete',
  'card:create',
  'card:update',
  'card:delete',
]

/** Ma trận quyền tập trung: role Board -> các action được phép. */
export const BOARD_PERMISSION_MATRIX: Readonly<Record<BoardRole, readonly BoardAction[]>> =
  Object.freeze({
    ADMIN: Object.freeze<BoardAction[]>([
      'board:view',
      'board:delete',
      'member:add',
      'member:remove',
      'member:updateRole',
      ...CONTENT_ACTIONS,
    ]),
    MEMBER: Object.freeze<BoardAction[]>(['board:view', ...CONTENT_ACTIONS]),
    OBSERVER: Object.freeze<BoardAction[]>(['board:view']),
  })

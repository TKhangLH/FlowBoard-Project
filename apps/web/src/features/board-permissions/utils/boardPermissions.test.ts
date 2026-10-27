import { describe, expect, it } from 'vitest'
import { BOARD_ACTIONS, BOARD_ROLES } from '../constants/boardPermission.constants'
import type { BoardAction, BoardRole } from '../types/boardPermission.types'
import { canBoard, parseBoardRole } from './boardPermissions'

const CONTENT: BoardAction[] = [
  'list:create',
  'list:update',
  'list:delete',
  'card:create',
  'card:update',
  'card:delete',
]
const EXPECTED: Record<BoardRole, BoardAction[]> = {
  ADMIN: ['board:view', 'board:delete', 'member:add', 'member:remove', ...CONTENT],
  MEMBER: ['board:view', ...CONTENT],
  OBSERVER: ['board:view'],
}

describe('canBoard - toàn bộ tổ hợp role/action', () => {
  for (const role of BOARD_ROLES) {
    for (const action of BOARD_ACTIONS) {
      const allowed = EXPECTED[role].includes(action)
      it(`${role} ${allowed ? 'được' : 'không được'} ${action}`, () => {
        expect(canBoard(role, action)).toBe(allowed)
      })
    }
  }

  it('đủ 3 role x 10 action', () => {
    expect(BOARD_ROLES).toHaveLength(3)
    expect(BOARD_ACTIONS).toHaveLength(10)
  })
})

describe('canBoard - role thiếu hoặc không hợp lệ', () => {
  const invalidRoles: unknown[] = [
    undefined,
    null,
    '',
    ' ',
    'admin',
    'Member',
    'ADMIN ',
    'OWNER',
    'GUEST',
    '__proto__',
    'constructor',
    'toString',
    0,
    1,
    true,
    {},
    [],
    ['ADMIN'],
  ]
  for (const role of invalidRoles) {
    it(`từ chối mọi action với role ${JSON.stringify(role) ?? String(role)}`, () => {
      for (const action of BOARD_ACTIONS) {
        expect(canBoard(role, action)).toBe(false)
      }
    })
  }

  it('action không tồn tại bị từ chối', () => {
    expect(canBoard('ADMIN', 'board:hack' as BoardAction)).toBe(false)
  })
})

describe('parseBoardRole', () => {
  it('nhận đúng 3 role hợp lệ', () => {
    for (const role of BOARD_ROLES) expect(parseBoardRole(role)).toBe(role)
  })
  it('trả null cho giá trị không hợp lệ', () => {
    for (const v of [undefined, null, '', 'admin', 'OWNER', 1, {}]) {
      expect(parseBoardRole(v)).toBeNull()
    }
  })
})

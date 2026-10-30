import { describe, expect, it } from 'vitest'
import { BOARD_ACTIONS, BOARD_ROLES } from '../constants/boardPermission.constants'
import type { BoardAction, BoardRole } from '../types/boardPermission.types'
import { canBoard, normalizeBoardRole, parseBoardRole } from './boardPermissions'

const CONTENT: BoardAction[] = [
  'list:create',
  'list:update',
  'list:delete',
  'card:create',
  'card:update',
  'card:delete',
]
const EXPECTED: Record<BoardRole, BoardAction[]> = {
  ADMIN: [
    'board:view',
    'board:delete',
    'member:add',
    'member:remove',
    'member:updateRole',
    ...CONTENT,
  ],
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

  it('đủ 3 role x 11 action', () => {
    expect(BOARD_ROLES).toHaveLength(3)
    expect(BOARD_ACTIONS).toHaveLength(11)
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

describe('normalizeBoardRole', () => {
  it('chuẩn hóa đúng 3 role PascalCase từ Backend schema / API contract', () => {
    expect(normalizeBoardRole('Admin')).toBe('ADMIN')
    expect(normalizeBoardRole('Member')).toBe('MEMBER')
    expect(normalizeBoardRole('Observer')).toBe('OBSERVER')
  })

  it('chấp nhận đúng 3 role UPPERCASE nội bộ', () => {
    expect(normalizeBoardRole('ADMIN')).toBe('ADMIN')
    expect(normalizeBoardRole('MEMBER')).toBe('MEMBER')
    expect(normalizeBoardRole('OBSERVER')).toBe('OBSERVER')
  })

  it('từ chối nghiêm ngặt vai trò Workspace (không suy Board role từ Workspace role)', () => {
    expect(normalizeBoardRole('OWNER')).toBeNull()
    expect(normalizeBoardRole('Owner')).toBeNull()
    expect(normalizeBoardRole('owner')).toBeNull()
  })

  it('từ chối vai trò không hỗ trợ hoặc viết thường', () => {
    expect(normalizeBoardRole('Guest')).toBeNull()
    expect(normalizeBoardRole('guest')).toBeNull()
    expect(normalizeBoardRole('admin')).toBeNull()
    expect(normalizeBoardRole('member')).toBeNull()
    expect(normalizeBoardRole('observer')).toBeNull()
    expect(normalizeBoardRole('Admin ')).toBeNull()
    expect(normalizeBoardRole(' Member')).toBeNull()
    expect(normalizeBoardRole('')).toBeNull()
    expect(normalizeBoardRole('   ')).toBeNull()
  })

  it('từ chối các kiểu dữ liệu phi chuỗi', () => {
    const invalidTypes: unknown[] = [
      undefined,
      null,
      0,
      1,
      true,
      false,
      {},
      [],
      ['Admin'],
      { role: 'Admin' },
    ]
    for (const val of invalidTypes) {
      expect(normalizeBoardRole(val)).toBeNull()
    }
  })

  it('kết hợp an toàn với canBoard', () => {
    const adminRole = normalizeBoardRole('Admin')
    const memberRole = normalizeBoardRole('Member')
    const observerRole = normalizeBoardRole('Observer')
    const workspaceOwnerRole = normalizeBoardRole('OWNER')

    expect(canBoard(adminRole, 'board:delete')).toBe(true)
    expect(canBoard(memberRole, 'board:delete')).toBe(false)
    expect(canBoard(memberRole, 'list:create')).toBe(true)
    expect(canBoard(observerRole, 'list:create')).toBe(false)
    expect(canBoard(observerRole, 'board:view')).toBe(true)
    expect(canBoard(workspaceOwnerRole, 'board:view')).toBe(false)
  })
})

describe('action member:updateRole - độc lập theo hợp đồng phân quyền', () => {
  it('Admin được phép thay đổi vai trò thành viên', () => {
    expect(canBoard('ADMIN', 'member:updateRole')).toBe(true)
    expect(canBoard(normalizeBoardRole('Admin'), 'member:updateRole')).toBe(true)
  })

  it('Member bị từ chối thay đổi vai trò thành viên', () => {
    expect(canBoard('MEMBER', 'member:updateRole')).toBe(false)
    expect(canBoard(normalizeBoardRole('Member'), 'member:updateRole')).toBe(false)
  })

  it('Observer bị từ chối thay đổi vai trò thành viên', () => {
    expect(canBoard('OBSERVER', 'member:updateRole')).toBe(false)
    expect(canBoard(normalizeBoardRole('Observer'), 'member:updateRole')).toBe(false)
  })

  it('Role không hợp lệ / null / undefined / Workspace role bị từ chối', () => {
    for (const invalid of [null, undefined, '', 'Guest', 'OWNER', 'admin', 123]) {
      expect(canBoard(normalizeBoardRole(invalid), 'member:updateRole')).toBe(false)
    }
  })
})

import { BOARD_ACTIONS, BOARD_ROLES, type BoardAction, type BoardRole } from './contracts.js';

const permissions: Readonly<Record<BoardRole, readonly BoardAction[]>> = {
  Admin: BOARD_ACTIONS,
  // Membership management is provisionally denied for Member, pending lead confirmation.
  Member: ['board.read', 'list.read', 'card.read', 'list.create', 'list.update', 'list.delete',
    'card.create', 'card.update', 'card.delete'],
  Observer: ['board.read', 'list.read', 'card.read'],
};

export function isBoardRole(value: unknown): value is BoardRole {
  return typeof value === 'string' && BOARD_ROLES.some(role => role === value);
}
export function isBoardAction(value: unknown): value is BoardAction {
  return typeof value === 'string' && BOARD_ACTIONS.some(action => action === value);
}
export function canBoardAction(role: unknown, action: unknown): boolean {
  return isBoardRole(role) && isBoardAction(action) && permissions[role].includes(action);
}

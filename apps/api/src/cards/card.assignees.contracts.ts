export interface CardAssigneeDto {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  initials: string;
}

export interface AssignableMemberDto {
  id: string;
  fullName: string;
  email: string;
  role: string;
  avatarUrl: string | null;
  initials: string;
}

export function getInitials(nameOrEmail: string): string {
  if (!nameOrEmail || typeof nameOrEmail !== 'string') return '';
  const trimmed = nameOrEmail.trim();
  if (!trimmed) return '';

  if (!trimmed.includes(' ')) {
    const prefix = trimmed.includes('@') ? trimmed.split('@')[0] : trimmed;
    return prefix.slice(0, 2).toUpperCase();
  }

  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const firstChar = parts[0][0];
  const lastChar = parts[parts.length - 1][0];
  return `${firstChar}${lastChar}`.toUpperCase();
}

export type CardAssigneeErrorCode =
  | 'VALIDATION_ERROR'
  | 'USER_NOT_BOARD_MEMBER'
  | 'CARD_NOT_FOUND'
  | 'BOARD_NOT_FOUND'
  | 'FORBIDDEN'
  | 'UNAUTHENTICATED'
  | 'INTERNAL_ERROR';

export class CardAssigneeError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 500,
    public readonly code: CardAssigneeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CardAssigneeError';
  }
}

export interface CardAssigneeRepository {
  getAssignableMembers(boardId: string, callerId: string): Promise<AssignableMemberDto[]>;
  assignMembers(cardId: string, userIds: string[], callerId: string): Promise<{ cardId: string; assignees: CardAssigneeDto[] }>;
  unassignMember(cardId: string, userId: string, callerId: string): Promise<{ cardId: string; assignees: CardAssigneeDto[] }>;
  getCardAssignees(cardId: string): Promise<CardAssigneeDto[]>;
}

export interface CardAssigneeService {
  getAssignableMembers(actor: { userId: string }, boardId: string): Promise<AssignableMemberDto[]>;
  assign(actor: { userId: string }, cardId: string, userIds: string[]): Promise<{ cardId: string; assignees: CardAssigneeDto[] }>;
  unassign(actor: { userId: string }, cardId: string, userId: string): Promise<{ cardId: string; assignees: CardAssigneeDto[] }>;
}

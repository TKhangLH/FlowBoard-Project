import { CardAssigneeError, type AssignableMemberDto, type CardAssigneeDto, type CardAssigneeRepository, type CardAssigneeService } from './card.assignees.contracts.js';

export function createCardAssigneeService(repository: CardAssigneeRepository): CardAssigneeService {
  return {
    async getAssignableMembers(actor: { userId: string }, boardId: string): Promise<AssignableMemberDto[]> {
      if (!actor?.userId) {
        throw new CardAssigneeError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      return repository.getAssignableMembers(boardId, actor.userId);
    },

    async assign(actor: { userId: string }, cardId: string, userIds: string[]): Promise<{ cardId: string; assignees: CardAssigneeDto[] }> {
      if (!actor?.userId) {
        throw new CardAssigneeError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      if (!userIds || userIds.length === 0) {
        throw new CardAssigneeError(400, 'VALIDATION_ERROR', 'Danh sách người dùng không được rỗng.');
      }
      return repository.assignMembers(cardId, userIds, actor.userId);
    },

    async unassign(actor: { userId: string }, cardId: string, userId: string): Promise<{ cardId: string; assignees: CardAssigneeDto[] }> {
      if (!actor?.userId) {
        throw new CardAssigneeError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
      }
      return repository.unassignMember(cardId, userId, actor.userId);
    },
  };
}

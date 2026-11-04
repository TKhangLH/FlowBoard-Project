import {
  ChecklistError,
  type CardChecklistsResponseDto,
  type ChecklistDto,
  type ChecklistItemUpdateResponseDto,
  type ChecklistRepository,
  type ChecklistService,
  type ChecklistSummaryDto,
} from './checklist.contracts.js';

export function createChecklistService(repository: ChecklistRepository): ChecklistService {
  function assertActor(actor: { userId: string }) {
    if (!actor?.userId) {
      throw new ChecklistError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  }

  return {
    async getCardChecklists(actor: { userId: string }, cardId: string): Promise<CardChecklistsResponseDto> {
      assertActor(actor);
      return repository.getCardChecklists(cardId, actor.userId);
    },

    async createChecklist(actor: { userId: string }, cardId: string, title: string): Promise<ChecklistDto> {
      assertActor(actor);
      return repository.createChecklist(cardId, title, actor.userId);
    },

    async updateChecklist(actor: { userId: string }, checklistId: string, title: string): Promise<ChecklistDto> {
      assertActor(actor);
      return repository.updateChecklist(checklistId, title, actor.userId);
    },

    async deleteChecklist(actor: { userId: string }, checklistId: string): Promise<void> {
      assertActor(actor);
      return repository.deleteChecklist(checklistId, actor.userId);
    },

    async createChecklistItem(
      actor: { userId: string },
      checklistId: string,
      content: string,
    ): Promise<ChecklistItemUpdateResponseDto> {
      assertActor(actor);
      return repository.createChecklistItem(checklistId, content, actor.userId);
    },

    async updateChecklistItem(
      actor: { userId: string },
      itemId: string,
      data: { isCompleted?: boolean; content?: string },
    ): Promise<ChecklistItemUpdateResponseDto> {
      assertActor(actor);
      return repository.updateChecklistItem(itemId, data, actor.userId);
    },

    async deleteChecklistItem(actor: { userId: string }, itemId: string): Promise<ChecklistSummaryDto> {
      assertActor(actor);
      return repository.deleteChecklistItem(itemId, actor.userId);
    },
  };
}

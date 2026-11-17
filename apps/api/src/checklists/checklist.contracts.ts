export interface ChecklistItemDto {
  id: string;
  checklistId: string;
  content: string;
  isCompleted: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface ChecklistSummaryDto {
  totalItems: number;
  completedItems: number;
  progressPercentage: number;
}

export interface ChecklistDto {
  id: string;
  cardId: string;
  title: string;
  position: number;
  totalItems: number;
  completedItems: number;
  progressPercentage: number;
  items: ChecklistItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CardChecklistsSummaryDto {
  totalChecklists: number;
  totalItems: number;
  completedItems: number;
  progressPercentage: number;
}

export interface CardChecklistsResponseDto {
  cardId: string;
  summary: CardChecklistsSummaryDto;
  checklists: ChecklistDto[];
}

export interface ChecklistItemUpdateResponseDto {
  item: ChecklistItemDto;
  checklistSummary: ChecklistSummaryDto;
}

export function calculateProgress(totalItems: number, completedItems: number): number {
  if (!totalItems || totalItems <= 0) return 0;
  const percentage = Math.round((completedItems / totalItems) * 100);
  return Math.min(100, Math.max(0, percentage));
}

export type ChecklistErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'CARD_NOT_FOUND'
  | 'CHECKLIST_NOT_FOUND'
  | 'CHECKLIST_ITEM_NOT_FOUND'
  | 'INTERNAL_ERROR';

export class ChecklistError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 500,
    public readonly code: ChecklistErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChecklistError';
  }
}

export interface ChecklistRepository {
  getCardChecklists(cardId: string, callerId: string): Promise<CardChecklistsResponseDto>;
  createChecklist(cardId: string, title: string, callerId: string): Promise<ChecklistDto>;
  updateChecklist(checklistId: string, title: string, callerId: string): Promise<ChecklistDto>;
  deleteChecklist(checklistId: string, callerId: string): Promise<void>;
  createChecklistItem(checklistId: string, content: string, callerId: string): Promise<ChecklistItemUpdateResponseDto>;
  updateChecklistItem(
    itemId: string,
    data: { isCompleted?: boolean; content?: string },
    callerId: string,
  ): Promise<ChecklistItemUpdateResponseDto>;
  deleteChecklistItem(itemId: string, callerId: string): Promise<ChecklistSummaryDto>;
}

export interface ChecklistService {
  getCardChecklists(actor: { userId: string }, cardId: string): Promise<CardChecklistsResponseDto>;
  createChecklist(actor: { userId: string }, cardId: string, title: string): Promise<ChecklistDto>;
  updateChecklist(actor: { userId: string }, checklistId: string, title: string): Promise<ChecklistDto>;
  deleteChecklist(actor: { userId: string }, checklistId: string): Promise<void>;
  createChecklistItem(
    actor: { userId: string },
    checklistId: string,
    content: string,
  ): Promise<ChecklistItemUpdateResponseDto>;
  updateChecklistItem(
    actor: { userId: string },
    itemId: string,
    data: { isCompleted?: boolean; content?: string },
  ): Promise<ChecklistItemUpdateResponseDto>;
  deleteChecklistItem(actor: { userId: string }, itemId: string): Promise<ChecklistSummaryDto>;
}

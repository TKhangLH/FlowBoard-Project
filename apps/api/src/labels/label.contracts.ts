export interface LabelRecord {
  id: string;
  boardId: string;
  name: string;
  color: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LabelDto {
  id: string;
  boardId: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface LabelRepository {
  findLabel(labelId: string): Promise<LabelRecord | null>;
  findLabelsByBoard(boardId: string): Promise<LabelRecord[]>;
  findLabelByName(boardId: string, name: string): Promise<LabelRecord | null>;
  createLabel(data: { boardId: string; name: string; color: string }): Promise<LabelRecord>;
  updateLabel(labelId: string, data: { name?: string; color?: string }): Promise<LabelRecord | null>;
  deleteLabel(labelId: string): Promise<boolean>;

  findCard(cardId: string): Promise<{ id: string; listId: string; boardId: string } | null>;
  getCardLabels(cardId: string): Promise<LabelRecord[]>;
  assignLabelToCard(cardId: string, labelId: string): Promise<boolean>;
  unassignLabelFromCard(cardId: string, labelId: string): Promise<boolean>;
  isLabelAssigned(cardId: string, labelId: string): Promise<boolean>;
}


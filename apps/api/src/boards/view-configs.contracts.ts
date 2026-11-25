export interface ViewConfigSettings {
  hiddenColumns?: string[];
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  groupBy?: string;
  filter?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ViewConfigDto {
  id: string;
  userId: string;
  boardId: string;
  viewTypeId: string;
  settings: ViewConfigSettings;
  isLastActive: boolean;
  updatedAt: string;
}

export interface UpsertViewConfigInput {
  settings: ViewConfigSettings;
  isLastActive?: boolean;
}

export interface BoardViewConfigRepository {
  listByBoardAndUser(boardId: string, userId: string): Promise<ViewConfigDto[]>;
  upsert(
    boardId: string,
    userId: string,
    viewTypeId: string,
    input: UpsertViewConfigInput,
  ): Promise<ViewConfigDto>;
  delete(boardId: string, userId: string, viewTypeId: string): Promise<boolean>;
}

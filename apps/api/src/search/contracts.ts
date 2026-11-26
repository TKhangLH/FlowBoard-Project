export interface SearchInput {
  q: string;
  type: 'all' | 'board' | 'card';
  boardId?: string;
  page: number;
  limit: number;
}
type SearchContext = { id: string; descriptionSnippet: string | null; boardId: string; boardName: string };
export type SearchItem = SearchContext & (
  | { type: 'board'; name: string; listId: null; listName: null }
  | { type: 'card'; title: string; listId: string; listName: string }
);
export interface SearchResult {
  items: SearchItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
export interface SearchRepository {
  search(userId: string, input: SearchInput): Promise<SearchResult>;
}

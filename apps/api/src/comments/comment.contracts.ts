import type { MentionDto, MentionMember, MentionSelection } from './mention.js';

export interface CommentAuthorDto {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  initials: string;
}

export interface CardCommentDto {
  id: string;
  cardId: string;
  content: string;
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
  author: CommentAuthorDto;
  mentions?: MentionDto[];
  contentHtml?: string;
}

export interface UpdatedComment extends CardCommentDto {
  newMentionUserIds: string[];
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

export type CommentErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'CARD_NOT_FOUND'
  | 'COMMENT_NOT_FOUND'
  | 'INTERNAL_ERROR';

export class CommentError extends Error {
  constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 500,
    public readonly code: CommentErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CommentError';
  }
}

export interface CommentRepository {
  getMentionSuggestions?(cardId: string, callerId: string, query: string): Promise<MentionMember[]>;
  getCardComments(cardId: string, callerId: string): Promise<CardCommentDto[]>;
  createComment(cardId: string, content: string, callerId: string, mentions?: MentionSelection[]): Promise<CardCommentDto>;
  updateComment(commentId: string, content: string, callerId: string, mentions?: MentionSelection[]): Promise<UpdatedComment>;
  deleteComment(commentId: string, callerId: string): Promise<void>;
}

export interface CommentService {
  getMentionSuggestions?(actor: { userId: string }, cardId: string, query: string): Promise<MentionMember[]>;
  getCardComments(actor: { userId: string }, cardId: string): Promise<CardCommentDto[]>;
  createComment(actor: { userId: string }, cardId: string, content: string, mentions?: MentionSelection[]): Promise<CardCommentDto>;
  updateComment(actor: { userId: string }, commentId: string, content: string, mentions?: MentionSelection[]): Promise<UpdatedComment>;
  deleteComment(actor: { userId: string }, commentId: string): Promise<void>;
}

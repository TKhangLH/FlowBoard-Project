import {
  CommentError,
  type CardCommentDto,
  type CommentRepository,
  type CommentService,
  type UpdatedComment,
} from './comment.contracts.js';
import type { MentionSelection } from './mention.js';

export function createCommentService(repository: CommentRepository): CommentService {
  function assertActor(actor: { userId: string }) {
    if (!actor?.userId) {
      throw new CommentError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  }

  return {
    async getMentionSuggestions(actor, cardId, query) {
      assertActor(actor);
      if (!repository.getMentionSuggestions) throw new CommentError(500, 'INTERNAL_ERROR', 'Mention repository chưa được cấu hình.');
      return repository.getMentionSuggestions(cardId, actor.userId, query);
    },
    async getCardComments(actor: { userId: string }, cardId: string): Promise<CardCommentDto[]> {
      assertActor(actor);
      return repository.getCardComments(cardId, actor.userId);
    },

    async createComment(actor: { userId: string }, cardId: string, content: string, mentions?: MentionSelection[]): Promise<CardCommentDto> {
      assertActor(actor);
      return repository.createComment(cardId, content, actor.userId, mentions);
    },

    async updateComment(actor: { userId: string }, commentId: string, content: string, mentions?: MentionSelection[]): Promise<UpdatedComment> {
      assertActor(actor);
      return repository.updateComment(commentId, content, actor.userId, mentions);
    },

    async deleteComment(actor: { userId: string }, commentId: string): Promise<void> {
      assertActor(actor);
      return repository.deleteComment(commentId, actor.userId);
    },
  };
}

import {
  CommentError,
  type CardCommentDto,
  type CommentRepository,
  type CommentService,
} from './comment.contracts.js';

export function createCommentService(repository: CommentRepository): CommentService {
  function assertActor(actor: { userId: string }) {
    if (!actor?.userId) {
      throw new CommentError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.');
    }
  }

  return {
    async getCardComments(actor: { userId: string }, cardId: string): Promise<CardCommentDto[]> {
      assertActor(actor);
      return repository.getCardComments(cardId, actor.userId);
    },

    async createComment(actor: { userId: string }, cardId: string, content: string): Promise<CardCommentDto> {
      assertActor(actor);
      return repository.createComment(cardId, content, actor.userId);
    },

    async updateComment(actor: { userId: string }, commentId: string, content: string): Promise<CardCommentDto> {
      assertActor(actor);
      return repository.updateComment(commentId, content, actor.userId);
    },

    async deleteComment(actor: { userId: string }, commentId: string): Promise<void> {
      assertActor(actor);
      return repository.deleteComment(commentId, actor.userId);
    },
  };
}

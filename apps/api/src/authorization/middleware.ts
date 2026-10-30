import type { FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { AuthenticatedActor, BoardAction, BoardAuthorization, BoardTarget } from './contracts.js';

export function createBoardPermissionMiddleware(options: {
  authorization: BoardAuthorization;
  action: BoardAction;
  /** Read the principal produced by existing auth. This must not read body/header user IDs. */
  actorFromRequest: (request: FastifyRequest) => AuthenticatedActor | null | undefined;
  /** Extract route resource IDs only; service resolves and verifies their real Board. */
  targetFromRequest: (request: FastifyRequest) => BoardTarget;
}): preHandlerHookHandler {
  return async request => {
    await options.authorization.assertAllowed({ actor: options.actorFromRequest(request),
      action: options.action, target: options.targetFromRequest(request) });
    // Deliberately no cached grant on the request: the service must authorize again.
  };
}

export interface NotificationGroupActor {
  id: string;
  name: string;
}

/** Merge an actor into a unique list preserving first-seen order while updating display names. */
export function mergeGroupActors(
  existing: readonly NotificationGroupActor[],
  incoming: NotificationGroupActor,
): NotificationGroupActor[] {
  let found = false;
  const next = existing.map((actor) => {
    if (actor.id !== incoming.id) return actor;
    found = true;
    return { id: actor.id, name: incoming.name };
  });
  if (!found) {
    next.push({ id: incoming.id, name: incoming.name });
  }
  return next;
}

/** Format a human-readable Vietnamese notification message for 1 or more commenters. */
export function formatCoalescedCommentMessage(params: {
  actors: readonly NotificationGroupActor[];
  groupCount: number;
  cardTitle: string;
  latestCommentContent: string;
}): string {
  const { actors, groupCount, cardTitle, latestCommentContent } = params;
  const first = actors[0]?.name || 'Thành viên FlowBoard';

  if (groupCount <= 1 && actors.length <= 1) {
    return `${first} đã bình luận trên thẻ '${cardTitle}': ${latestCommentContent}`;
  }
  if (actors.length <= 1) {
    return `${first} đã bình luận ${groupCount} lần trên thẻ '${cardTitle}'`;
  }
  if (actors.length === 2) {
    return `${first} và ${actors[1].name} đã bình luận (${groupCount} bình luận) trên thẻ '${cardTitle}'`;
  }
  const othersCount = actors.length - 2;
  return `${first}, ${actors[1].name} và ${othersCount} người khác đã bình luận trên thẻ '${cardTitle}'`;
}

export function parseGroupActors(raw: unknown): NotificationGroupActor[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is NotificationGroupActor => (
    Boolean(item)
    && typeof item === 'object'
    && typeof (item as NotificationGroupActor).id === 'string'
    && typeof (item as NotificationGroupActor).name === 'string'
  ));
}

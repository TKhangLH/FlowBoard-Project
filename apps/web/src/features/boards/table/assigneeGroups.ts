import type { AssigneeGroup } from './tableApi'

/** BE paginates unique cards, then fans each page out into groups. */
export function mergeAssigneeGroups(previous: AssigneeGroup[], page: AssigneeGroup[]) {
  const groups = new Map(previous.map(group => [group.groupKey, group]))
  for (const group of page) {
    const cards = new Map(groups.get(group.groupKey)?.cards.map(card => [card.id, card]))
    for (const card of group.cards) cards.set(card.id, card)
    groups.set(group.groupKey, { ...group, cards: [...cards.values()] })
  }
  return [...groups.values()].filter(group => !group.isUnassigned)
    .concat([...groups.values()].filter(group => group.isUnassigned))
}

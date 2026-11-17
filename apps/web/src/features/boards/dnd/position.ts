import { z } from 'zod'
import type { Board } from '../types/board.types'
import type { MoveCardIntent } from './model'
import { generateKeyBetween } from './vendor/fractional-indexing.js'

// The current BE accepts positive Base62 keys, including some noncanonical keys.
export const serverPositionSchema = z.string().min(1).refine(value => {
  if (!/^[a-z][0-9A-Za-z]+$/.test(value)) return false
  return value.length >= value.charCodeAt(0) - 97 + 2
})

export const fractionalPositionSchema = z.string().min(1).regex(/^[A-Za-z][0-9A-Za-z]+$/).refine(value => {
  try { generateKeyBetween(value, null); return true } catch { return false }
}, 'Khóa fractional indexing không hợp lệ.')

export function positionForMove(board: Board, intent: MoveCardIntent): string {
  const list = board.lists.find(item => item.id === intent.targetListId)
  const key = (id: string | null) => {
    if (id === null) return null
    const value = list?.cards.find(card => card.id === id)?.position
    if (!value) throw new Error('Thiếu khóa thứ tự của thẻ bên cạnh.')
    if (!fractionalPositionSchema.safeParse(value).success) throw new Error('Khóa thứ tự của thẻ bên cạnh không hợp lệ.')
    return value
  }
  const previous = key(intent.previousCardId)
  const next = key(intent.nextCardId)
  if (previous !== null && next !== null && previous >= next) throw new Error('Thứ tự thẻ không khớp với khóa vị trí từ máy chủ.')
  return fractionalPositionSchema.parse(generateKeyBetween(previous, next))
}

// Base62 is case-sensitive. Default localeCompare reverses e.g. aZ / aa.
// Compare each alphabet symbol through an order-preserving collation alphabet.
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const collated = (key: string) => Array.from(key, digit => String(alphabet.indexOf(digit)).padStart(2, '0')).join('')
export const comparePositions = (a: string, b: string) => collated(a).localeCompare(collated(b), 'en', { numeric: false })

export function sortBoardCards(board: Board): Board {
  const valid = (position: unknown) => serverPositionSchema.safeParse(position).success || fractionalPositionSchema.safeParse(position).success
  return { ...board, lists: board.lists.map(list => {
    // Unknown legacy keys have no authoritative order. Preserve their slots.
    const ordered = list.cards.filter(card => valid(card.position))
      .sort((a, b) => comparePositions(a.position!, b.position!))
    let index = 0
    return { ...list, cards: list.cards.map(card => valid(card.position) ? ordered[index++] : card) }
  }) }
}

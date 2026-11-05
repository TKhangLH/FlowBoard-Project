import { createContext } from 'react'
import type { Board } from '../types/board.types'

export const CardDetailsContext = createContext<{ board?: Board; openCard: (id: string) => void }>({ openCard: () => {} })

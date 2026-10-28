export interface BoardCardItem {
  id: string
  title: string
}

export interface BoardList {
  id: string
  title: string
  cards: BoardCardItem[]
}

export interface Board {
  id: string
  name: string
  lists: BoardList[]
}

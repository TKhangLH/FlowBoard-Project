import { useState } from 'react'
import { MOCK_BOARDS } from '../data/mockBoards'
import { AppHeader } from '../components/AppHeader'
import { BoardGrid } from '../components/BoardGrid'
import { KanbanBoard } from '../components/KanbanBoard'

export function BoardLayoutPreview() {
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const selectedBoard = MOCK_BOARDS.find((board) => board.id === selectedBoardId) ?? null

  return (
    <div className="min-h-screen bg-[#10151d] text-gray-100">
      <AppHeader />
      <main className="mx-auto w-full max-w-[1600px] min-w-0 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {selectedBoard ? (
          <KanbanBoard board={selectedBoard} onBack={() => setSelectedBoardId(null)} />
        ) : (
          <>
            <div className="mb-6">
              <h1 className="text-2xl font-semibold tracking-tight text-gray-50">Bảng công việc</h1>
              <p className="mt-1 text-sm text-gray-400">
                Chọn một bảng để xem các danh sách và thẻ công việc.
              </p>
            </div>
            <BoardGrid boards={MOCK_BOARDS} onSelect={setSelectedBoardId} />
          </>
        )}
      </main>
    </div>
  )
}

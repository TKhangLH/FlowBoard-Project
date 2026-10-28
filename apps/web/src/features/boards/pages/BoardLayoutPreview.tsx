import { useState } from 'react'
import { MOCK_BOARDS } from '../data/mockBoards'
import { AppHeader } from '../components/AppHeader'
import { BoardGrid } from '../components/BoardGrid'
import { KanbanBoard } from '../components/KanbanBoard'
import { PageContainer, PageHeading } from '../../../shared'

export function BoardLayoutPreview() {
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const selectedBoard = MOCK_BOARDS.find((board) => board.id === selectedBoardId) ?? null

  const width = selectedBoard ? 'fluid' : 'contained'

  return (
    <div className="min-h-screen bg-[#0b0f19] text-gray-100 flex flex-col">
      <AppHeader width={width} />
      <PageContainer width={width} className="flex-1">
        {selectedBoard ? (
          <KanbanBoard board={selectedBoard} onBack={() => setSelectedBoardId(null)} />
        ) : (
          <>
            <div className="pb-8 border-b border-gray-800/80">
              <PageHeading
                title="Bảng công việc"
                description="Chọn một bảng để xem các danh sách và thẻ công việc."
              />
            </div>
            <div className="mt-8">
              <BoardGrid boards={MOCK_BOARDS} onSelect={setSelectedBoardId} />
            </div>
          </>
        )}
      </PageContainer>
    </div>
  )
}

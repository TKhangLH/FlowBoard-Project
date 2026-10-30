import { useState } from 'react'
import { MOCK_BOARDS } from '../data/mockBoards'
import { useBoardStore } from '../stores/useBoardStore'
import { isMockMode } from '../../../dataMode'
import { AppHeader } from '../components/AppHeader'
import { BoardGrid } from '../components/BoardGrid'
import { KanbanBoard } from '../components/KanbanBoard'
import { PageContainer, PageHeading } from '../../../shared'

export function BoardLayoutPreview() {
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null)
  const storedBoards = useBoardStore((state) => state.boards)
  const boards = isMockMode() ? storedBoards : MOCK_BOARDS
  const selectedBoard = boards.find((board) => board.id === selectedBoardId) ?? null

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--clr-bg)', color: 'var(--clr-text)' }}>
      <AppHeader />
      <PageContainer className="flex-1">
        {selectedBoard ? (
          <KanbanBoard board={selectedBoard} onBack={() => setSelectedBoardId(null)} />
        ) : (
          <>
            <div className="pb-8 border-b" style={{ borderColor: 'var(--clr-border)' }}>
              <PageHeading
                title="Bảng công việc"
                description="Chọn một bảng để xem các danh sách và thẻ công việc."
              />
            </div>
            <div className="mt-8">
              <BoardGrid boards={boards} onSelect={setSelectedBoardId} />
            </div>
          </>
        )}
      </PageContainer>
    </div>
  )
}

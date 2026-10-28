import { useAuthStore, LoginPage } from './features/auth'
import { WorkspacePage } from './features/workspaces'
import { BoardLayoutPreview } from './features/boards'

const showBoardPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'boards'

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  if (showBoardPreview) {
    return <BoardLayoutPreview />
  }

  return isAuthenticated ? <WorkspacePage /> : <LoginPage />
}

export default App

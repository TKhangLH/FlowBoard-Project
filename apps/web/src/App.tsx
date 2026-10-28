import { LoginPage } from './features/auth'
import { BoardLayoutPreview } from './features/boards'

const showBoardPreview =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('preview') === 'boards'

function App() {
  return showBoardPreview ? <BoardLayoutPreview /> : <LoginPage />
}

export default App

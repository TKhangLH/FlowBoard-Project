import { useAuthStore, LoginPage } from './features/auth'
import { WorkspacePage } from './features/workspaces'

function App() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)

  return isAuthenticated ? <WorkspacePage /> : <LoginPage />
}

export default App

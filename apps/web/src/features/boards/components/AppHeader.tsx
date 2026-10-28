import { AppHeader as SharedAppHeader, type PageWidth } from '../../../shared'

interface AppHeaderProps {
  width?: PageWidth
}

export function AppHeader({ width = 'contained' }: AppHeaderProps) {
  return (
    <SharedAppHeader badge="Board" width={width}>
      <span className="shrink-0 rounded-md border border-gray-800 px-2 py-0.5 text-xs text-gray-400">
        Dữ liệu mẫu — chưa kết nối API
      </span>
    </SharedAppHeader>
  )
}

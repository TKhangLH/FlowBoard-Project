import { AppHeader as SharedAppHeader, type PageWidth } from '../../../shared'

interface AppHeaderProps {
  width?: PageWidth
}

export function AppHeader({ width = 'contained' }: AppHeaderProps) {
  return (
    <SharedAppHeader badge="Board" width={width}>
      <span
        className="shrink-0 rounded-md border px-2 py-0.5 text-xs"
        style={{
          borderColor: 'var(--clr-border)',
          color: 'var(--clr-text-muted)',
        }}
      >
        Dữ liệu mẫu — chưa kết nối API
      </span>
    </SharedAppHeader>
  )
}

import type { ReactNode } from 'react'
import { BrandLogo } from './BrandLogo'
import { ThemeToggle } from './ThemeToggle'
import { GlobalSearch } from '../../features/search/GlobalSearch'
import { PAGE_WIDTH_CLASS, PAGE_X_PADDING, type PageWidth } from './pageLayout'

interface AppHeaderProps {
  badge?: string
  width?: PageWidth
  children?: ReactNode
}

export function AppHeader({ badge, width = 'contained', children }: AppHeaderProps) {
  return (
    <header
      className={`sticky top-0 z-40 border-b backdrop-blur-md`}
      style={{
        backgroundColor: 'var(--clr-surface-header)',
        borderColor: 'var(--clr-border)',
      }}
    >
      <div
        className={`mx-auto flex h-16 w-full items-center justify-between gap-3 ${PAGE_WIDTH_CLASS[width]} ${PAGE_X_PADDING}`}
      >
        <BrandLogo size="md" className="max-sm:[&>span:last-child]:hidden">
          {badge && (
            <span
              className="ml-2.5 hidden max-w-48 truncate rounded-full border px-2 py-0.5 text-xs font-medium xl:inline-block"
              style={{
                backgroundColor: 'var(--clr-accent-soft-bg)',
                color: 'var(--clr-accent-soft-text)',
                borderColor: 'var(--clr-accent-soft-border)',
              }}
            >
              {badge}
            </span>
          )}
        </BrandLogo>

        <div className="flex min-w-0 items-center gap-2">
          <GlobalSearch />
          {children}
          <ThemeToggle />
        </div>
      </div>
    </header>
  )
}

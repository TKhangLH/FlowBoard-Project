import type { ReactNode } from 'react'
import { PAGE_WIDTH_CLASS, PAGE_X_PADDING, type PageWidth } from './pageLayout'

interface PageContainerProps {
  width?: PageWidth
  className?: string
  children: ReactNode
}

export function PageContainer({ width = 'contained', className = '', children }: PageContainerProps) {
  return (
    <main
      className={`mx-auto w-full min-w-0 ${PAGE_WIDTH_CLASS[width]} ${PAGE_X_PADDING} py-8 sm:py-10 ${className}`.trim()}
    >
      {children}
    </main>
  )
}

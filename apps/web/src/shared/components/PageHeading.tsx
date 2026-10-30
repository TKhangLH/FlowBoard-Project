import type { ReactNode } from 'react'

interface PageHeadingProps {
  title: ReactNode
  description?: ReactNode
  className?: string
}

export function PageHeading({ title, description, className = '' }: PageHeadingProps) {
  return (
    <div className={`min-w-0 max-w-full ${className}`.trim()}>
      <h1
        className="text-2xl sm:text-3xl font-bold leading-snug tracking-tight [overflow-wrap:anywhere]"
        style={{ color: 'var(--clr-text)' }}
      >
        {title}
      </h1>
      {description && (
        <p className="mt-1 text-sm" style={{ color: 'var(--clr-text-muted)' }}>
          {description}
        </p>
      )}
    </div>
  )
}

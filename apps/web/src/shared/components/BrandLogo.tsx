import type { ReactNode } from 'react'

type BrandLogoSize = 'sm' | 'md' | 'lg'

interface BrandLogoProps {
  size?: BrandLogoSize
  className?: string
  children?: ReactNode
}

// Tỉ lệ icon
const SIZE_STYLES: Record<BrandLogoSize, { icon: string; text: string; gap: string }> = {
  sm: { icon: 'h-8 w-8', text: 'text-base', gap: 'gap-2' },
  md: { icon: 'h-10 w-10', text: 'text-lg', gap: 'gap-3' },
  lg: { icon: 'h-12 w-12', text: 'text-2xl', gap: 'gap-3' },
}

export function BrandLogo({ size = 'md', className = '', children }: BrandLogoProps) {
  const styles = SIZE_STYLES[size]

  return (
    <div className={`flex items-center shrink-0 ${styles.gap} ${className}`.trim()}>
      <span className={`relative flex shrink-0 items-center justify-center overflow-hidden ${styles.icon}`}>
        <img
          src="/icon-logo.png"
          alt=""
          aria-hidden="true"
          className="h-full w-full object-contain"
        />
      </span>
      <span className="flex items-center shrink-0">
        <span
          className={`${styles.text} font-bold tracking-tight bg-clip-text text-transparent whitespace-nowrap`}
          style={{
            backgroundImage:
              'linear-gradient(to right, var(--clr-brand-from), var(--clr-brand-to))',
          }}
        >
          FlowBoard
        </span>
        {children}
      </span>
    </div>
  )
}

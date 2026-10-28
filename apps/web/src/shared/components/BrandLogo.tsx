import type { ReactNode } from 'react'

type BrandLogoSize = 'sm' | 'md' | 'lg'

interface BrandLogoProps {
  size?: BrandLogoSize
  className?: string
  children?: ReactNode
}
// tỉ lệ icon
const SIZE_STYLES: Record<BrandLogoSize, { icon: string; text: string; gap: string }> = {
  sm: { icon: 'h-8 w-8', text: 'text-base', gap: 'gap-2' },
  md: { icon: 'h-10 w-10', text: 'text-lg', gap: 'gap-3' },
  lg: { icon: 'h-12 w-12', text: 'text-2xl', gap: 'gap-3' },
}

export function BrandLogo({ size = 'md', className = '', children }: BrandLogoProps) {
  const styles = SIZE_STYLES[size]

  return (
    <div className={`flex items-center ${styles.gap} ${className}`.trim()}>
      { }
      <span className={`relative flex shrink-0 items-center justify-center overflow-hidden ${styles.icon}`}>
        <img
          src="/icon-logo.png"
          alt=""
          aria-hidden="true"
          className="h-full w-full scale-[1.3] object-contain"
        />
      </span>
      <span className="flex items-center">
        <span
          className={`${styles.text} font-bold tracking-tight bg-gradient-to-r from-white to-gray-400 bg-clip-text text-transparent`}
        >
          FlowBoard
        </span>
        {children}
      </span>
    </div>
  )
}

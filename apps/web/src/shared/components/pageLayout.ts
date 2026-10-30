export type PageWidth = 'contained' | 'fluid'
export const PAGE_X_PADDING = 'px-4 sm:px-6 lg:px-8'
export const PAGE_WIDTH_CLASS: Record<PageWidth, string> = {
  contained: 'max-w-[1280px]',
  fluid: 'max-w-none',
}

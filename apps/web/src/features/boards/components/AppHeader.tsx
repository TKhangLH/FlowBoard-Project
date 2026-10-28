import { BrandLogo } from '../../../shared'

export function AppHeader() {
  return (
    <header className="border-b border-[#232c3a] bg-[#10151d]">
      <div className="mx-auto flex h-14 w-full max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <BrandLogo size="md">
          <span className="hidden sm:inline-block ml-2.5 text-xs px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium">
            Board
          </span>
        </BrandLogo>
        <span className="shrink-0 rounded-md border border-[#2a3342] px-2 py-0.5 text-xs text-gray-400">
          Dữ liệu mẫu — chưa kết nối API
        </span>
      </div>
    </header>
  )
}

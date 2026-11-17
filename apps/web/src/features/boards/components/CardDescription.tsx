import { AlignLeft } from 'lucide-react'

export function CardDescription() {
  return <section aria-label="Mô tả" className="space-y-3">
    <div className="flex items-center gap-2">
      <AlignLeft className="h-4 w-4 text-[var(--clr-text-muted)]" aria-hidden="true" />
      <h3 className="font-semibold">Mô tả</h3>
    </div>
    {/* TODO(BE): Cần field mô tả của thẻ và API đọc/cập nhật mô tả. */}
    <button
      type="button"
      disabled
      title="Sắp có"
      aria-label="Thêm mô tả chi tiết hơn"
      className="w-full rounded-lg bg-[var(--clr-surface-badge)] px-3 py-3 text-left text-sm text-[var(--clr-text-muted)] disabled:cursor-not-allowed"
    >
      Thêm mô tả chi tiết hơn...
    </button>
  </section>
}

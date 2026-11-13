export function GroupByMenu({ grouped, onChange, allowFlat = true }: {
  grouped: boolean
  onChange: (grouped: boolean) => void
  allowFlat?: boolean
}) {
  return (
    <label className="table-group-by-label">
      <span>Nhóm theo</span>
      <div className="table-group-by-select-wrapper">
        <span className="table-group-by-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18M7 12h10M10 18h4" />
          </svg>
        </span>
        <select
          aria-label="Nhóm theo"
          value={grouped ? 'list' : ''}
          onChange={event => onChange(event.target.value === 'list')}
        >
          {allowFlat && <option value="">Không nhóm</option>}
          <option value="list">Danh sách (List)</option>
        </select>
        <span className="table-select-arrow" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </div>
    </label>
  )
}

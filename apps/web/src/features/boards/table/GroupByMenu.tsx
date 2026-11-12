export function GroupByMenu({ grouped, onChange, allowFlat = true }: {
  grouped: boolean
  onChange: (grouped: boolean) => void
  allowFlat?: boolean
}) {
  return <label className="label-button">Group By{' '}
    <select aria-label="Group By" value={grouped ? 'list' : ''}
      onChange={event => onChange(event.target.value === 'list')}>
      {allowFlat && <option value="">Không gom nhóm</option>}
      <option value="list">Gom nhóm theo List</option>
    </select>
  </label>
}

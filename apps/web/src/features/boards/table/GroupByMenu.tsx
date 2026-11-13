export type GroupBy = '' | 'list' | 'assignee'

export function GroupByMenu({ value, onChange, allowFlat = true }: {
  value: GroupBy
  onChange: (grouped: GroupBy) => void
  allowFlat?: boolean
}) {
  return <label className="label-button">Group By{' '}
    <select aria-label="Group By" value={value}
      onChange={event => onChange(event.target.value as GroupBy)}>
      {allowFlat && <option value="">Không gom nhóm</option>}
      <option value="list">Gom nhóm theo List</option>
      <option value="assignee">Gom nhóm theo Thành viên phụ trách</option>
    </select>
  </label>
}

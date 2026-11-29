import { Check } from 'lucide-react'
import { useId } from 'react'
import { getLabelColor, LABEL_PALETTE } from './labelColors'
import './labelColors.css'

export function LabelColorPicker({ value, onChange, disabled, originalColor }: {
  value: string
  onChange: (color: string) => void
  disabled: boolean
  originalColor?: string
}) {
  const name = useId()
  const current = getLabelColor(value)
  const options = originalColor?.startsWith('#')
    ? [...LABEL_PALETTE, { value: originalColor, ...getLabelColor(originalColor) }]
    : LABEL_PALETTE

  return <fieldset disabled={disabled}>
    <legend className="text-sm">Màu nhãn <span className="label-color-name">· {current.name}</span></legend>
    <div className="label-color-grid">
      {options.map(option => <label key={option.value} className="label-color-option" title={option.name}>
        <input type="radio" name={name} value={option.value} aria-label={option.name}
          checked={option.value === value} onChange={() => onChange(option.value)} />
        <span className="label-color-swatch" style={{ backgroundColor: option.background, color: getLabelColor(option.value).text }}>
          {option.value === value && <Check size={15} aria-hidden="true" />}
        </span>
      </label>)}
    </div>
  </fieldset>
}

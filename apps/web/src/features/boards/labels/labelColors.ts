type HexColor = `#${string}`

const families = [
  ['green', 'Xanh lá', '#baf3db', '#4bce97', '#216e4e'],
  ['yellow', 'Vàng', '#f8e6a0', '#e2b203', '#7f5f01'],
  ['orange', 'Cam', '#ffe2bd', '#faa53d', '#974f0c'],
  ['red', 'Đỏ', '#ffd5d2', '#f87168', '#ae2e24'],
  ['purple', 'Tím', '#dfd8fd', '#9f8fef', '#5e4db2'],
  ['blue', 'Xanh dương', '#cce0ff', '#579dff', '#0055cc'],
  ['sky', 'Xanh ngọc', '#c6edfb', '#6cc3e0', '#206a83'],
  ['lime', 'Xanh chanh', '#d3f1a7', '#94c748', '#4c6b1f'],
  ['pink', 'Hồng', '#fdd0ec', '#e774bb', '#943d73'],
  ['gray', 'Xám', '#dcdfe4', '#8590a2', '#44546f'],
] as const

type Family = typeof families[number][0]
export type PaletteColor = Family | `${Family}-light` | `${Family}-dark`

export const LABEL_PALETTE = (['light', 'base', 'dark'] as const).flatMap((shade, index) =>
  families.map(([family, name, ...colors]) => ({
    value: (shade === 'base' ? family : `${family}-${shade}`) as PaletteColor,
    name: shade === 'base' ? name : `${name} ${shade === 'light' ? 'nhạt' : 'đậm'}`,
    background: colors[index],
  })),
)

const paletteByValue = new Map<string, typeof LABEL_PALETTE[number]>(LABEL_PALETTE.map(entry => [entry.value, entry]))

export function normalizeLabelColor(color: string): PaletteColor | HexColor {
  const value = color.trim().toLowerCase()
  const preset = paletteByValue.get(value)
  if (preset) return preset.value
  if (/^#[0-9a-f]{6}$/.test(value)) return value as HexColor
  if (/^#[0-9a-f]{3}$/.test(value)) return value.replace(/[0-9a-f]/g, digit => digit + digit) as HexColor
  return 'gray'
}

export function getLabelColor(color: string) {
  const value = normalizeLabelColor(color)
  const preset = paletteByValue.get(value)
  const background = preset?.background ?? value
  const [red, green, blue] = [1, 3, 5].map(index => {
    const channel = parseInt(background.slice(index, index + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue
  return { name: preset?.name ?? background.toUpperCase(), background, text: light > 0.179 ? '#000' : '#fff' }
}

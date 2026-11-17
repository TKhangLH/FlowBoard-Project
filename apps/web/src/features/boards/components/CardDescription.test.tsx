// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CardDescription } from './CardDescription'

afterEach(cleanup)

describe('CardDescription', () => {
  it('renders all six heading levels', () => {
    render(<CardDescription description={'# Một\n\n## Hai\n\n### Ba\n\n#### Bốn\n\n##### Năm\n\n###### Sáu'} />)

    for (const [index, name] of ['Một', 'Hai', 'Ba', 'Bốn', 'Năm', 'Sáu'].entries()) {
      expect(screen.getByRole('heading', { level: index + 1, name })).toBeTruthy()
    }
  })

  it('renders ordered, unordered and nested lists, bold and italic text', () => {
    const { container } = render(<CardDescription description={[
      '- **Việc chính**',
      '  - *Việc con*',
      '',
      '1. Bước một',
      '2. Bước hai',
    ].join('\n')} />)

    expect(container.querySelector('ul > li > strong')?.textContent).toBe('Việc chính')
    expect(container.querySelector('ul ul > li > em')?.textContent).toBe('Việc con')
    expect(container.querySelectorAll('ol > li')).toHaveLength(2)
    expect(screen.getByText('Bước hai')).toBeTruthy()
  })

  it('renders inline code and fenced code without removing indentation or trailing spaces', () => {
    const code = '  const message = "Xin chào";  \n    console.log(message);\n'
    const { container } = render(<CardDescription description={`Dùng \`message\`.\n\n\`\`\`ts\n${code}\`\`\``} />)

    expect(container.querySelector('p > code')?.textContent).toBe('message')
    expect(screen.getByRole('region', { name: 'Khối mã trong mô tả thẻ' }).querySelector('code')?.textContent).toBe(code)
  })

  it('renders a GFM table in its own focusable scrolling region', () => {
    render(<CardDescription description={'| Công việc | Trạng thái |\n| --- | --- |\n| Viết giao diện | Hoàn tất |'} />)

    const region = screen.getByRole('region', { name: 'Bảng trong mô tả thẻ' })
    expect(region.tabIndex).toBe(0)
    const table = within(region).getByRole('table')
    expect(within(table).getByRole('columnheader', { name: 'Công việc' })).toBeTruthy()
    expect(within(table).getByRole('cell', { name: 'Hoàn tất' })).toBeTruthy()
    expect(within(table).getAllByRole('row')).toHaveLength(2)
  })

  it('renders checked and unchecked GFM tasks as disabled, noninteractive checkboxes', () => {
    render(<CardDescription description={'- [x] Đã làm\n- [ ] Chưa làm'} />)

    const checkboxes = screen.getAllByRole('checkbox') as HTMLInputElement[]
    expect(checkboxes.map(checkbox => checkbox.checked)).toEqual([true, false])
    for (const checkbox of checkboxes) {
      expect(checkbox.disabled).toBe(true)
      checkbox.click()
      checkbox.focus()
      expect(document.activeElement).not.toBe(checkbox)
    }
    expect(checkboxes.map(checkbox => checkbox.checked)).toEqual([true, false])
  })

  it('renders Vietnamese plain text and separate paragraphs from legacy descriptions', () => {
    const { container } = render(<CardDescription description={'Mô tả thẻ cũ: cần kiểm tra giao diện.\n\nTiếp tục vào ngày mai.'} />)

    expect(screen.getByText('Mô tả thẻ cũ: cần kiểm tra giao diện.')).toBeTruthy()
    expect(screen.getByText('Tiếp tục vào ngày mai.')).toBeTruthy()
    expect(container.querySelectorAll('p')).toHaveLength(2)
  })

  it('shows the empty description message', () => {
    render(<CardDescription description="" />)
    expect(screen.getByText('Chưa có mô tả.')).toBeTruthy()
  })

  it('does not trim leading indentation into a different Markdown construct', () => {
    const { container } = render(<CardDescription description={'    # Đây là mã, không phải heading\n'} />)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(container.querySelector('pre code')?.textContent).toBe('# Đây là mã, không phải heading\n')
  })

  it('skips raw HTML, scripts and event handlers while preserving normal Markdown', () => {
    const { container } = render(<CardDescription description={[
      '<script>globalThis.syntheticAttack = true</script>',
      '',
      '<iframe src="https://outside.example"></iframe>',
      '',
      '<img src="invalid" onerror="globalThis.syntheticAttack = true">',
      '',
      '<a href="javascript:alert(1)" onclick="alert(1)">HTML link</a>',
      '',
      '**Nội dung an toàn**',
    ].join('\n')} />)

    expect(container.querySelector('script, iframe, img, a, [onclick], [onerror]')).toBeNull()
    expect(container.textContent).not.toContain('globalThis.syntheticAttack')
    expect(screen.getByText('Nội dung an toàn').tagName).toBe('STRONG')
  })

  it('displays HTML inside a code fence as code without creating HTML elements', () => {
    const { container } = render(<CardDescription description={'```html\n<script>alert("synthetic")</script>\n```'} />)
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('pre code')?.textContent).toBe('<script>alert("synthetic")</script>\n')
  })

  it.each(['javascript:alert%281%29', 'JaVaScRiPt:alert%281%29', 'javascript&#58;alert%281%29', 'data:text/html,synthetic', 'vbscript:synthetic'])(
    'blocks the unsafe Markdown URL %s', href => {
      const { container } = render(<CardDescription description={`[Liên kết nguy hiểm](${href})`} />)
      const anchor = container.querySelector('a')
      expect(anchor?.textContent).toBe('Liên kết nguy hiểm')
      expect(anchor?.getAttribute('href') || '').toBe('')
      expect(anchor?.hasAttribute('target')).toBe(false)
    },
  )

  it.each([
    'https://outside.example/docs',
    'http://outside.example/docs',
    '//outside.example/docs',
    'HTTPS://outside.example/docs',
    'hTtPs://outside.example/docs',
    'hTtP://outside.example/docs',
    'https://localhost@outside.example/docs',
  ])('opens the external HTTP(S) URL %s safely in a new tab', href => {
    render(<CardDescription description={`[Tài liệu](${href} "Ghi chú")`} />)
    const link = screen.getByRole('link', { name: 'Tài liệu' })
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('title')).toBe('Ghi chú')
  })

  it('uses a new tab for a different origin even when the hostname is the same', () => {
    const url = new URL('/cards', window.location.href)
    url.port = url.port === '43210' ? '43211' : '43210'
    render(<CardDescription description={`[Khác cổng](${url.href})`} />)
    expect(screen.getByRole('link', { name: 'Khác cổng' }).getAttribute('target')).toBe('_blank')
  })

  it.each([
    '/cards/one',
    './cards/one',
    '#mo-ta',
    `${window.location.origin}/cards/one`,
    `//${window.location.host}/cards/one`,
    'mailto:synthetic@example.test',
  ])('preserves current navigation for %s', href => {
    render(<CardDescription description={`[Đi tiếp](${href})`} />)
    const link = screen.getByRole('link', { name: 'Đi tiếp' })
    expect(link.getAttribute('href')).toBe(href)
    expect(link.hasAttribute('target')).toBe(false)
    expect(link.hasAttribute('rel')).toBe(false)
  })

  it('renders GFM bare URL autolinks with the external link policy', () => {
    render(<CardDescription description="Xem https://outside.example/docs" />)
    expect(screen.getByRole('link', { name: 'https://outside.example/docs' }).getAttribute('target')).toBe('_blank')
  })
})

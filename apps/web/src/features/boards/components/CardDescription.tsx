import Markdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import './CardDescription.css'

interface CardDescriptionProps {
  description: string
}

const sanitizeSchema = {
  ...defaultSchema,
  // Let react-markdown's default URL filter validate hrefs after sanitization.
  // Unlike the sanitizer's protocol list, it accepts safe mixed-case HTTP(S).
  protocols: { ...defaultSchema.protocols, href: [] },
}

function isExternalHttpLink(href: string | undefined): boolean {
  if (!href || typeof window === 'undefined') return false

  try {
    const url = new URL(href, window.location.href)
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin !== window.location.origin
  } catch {
    return false
  }
}

const components: Components = {
  a: ({ href, title, children }) => (
    <a
      href={href}
      title={title}
      {...(isExternalHttpLink(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {children}
    </a>
  ),
  input: ({ checked }) => <input type="checkbox" checked={Boolean(checked)} disabled readOnly />,
  table: ({ children }) => (
    <div className="card-description__table-scroll" role="region" aria-label="Bảng trong mô tả thẻ" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
  pre: ({ children }) => (
    <pre role="region" aria-label="Khối mã trong mô tả thẻ" tabIndex={0}>{children}</pre>
  ),
}

export function CardDescription({ description }: CardDescriptionProps) {
  return (
    <div className="card-description">
      {description === '' ? (
        <p className="card-description__empty">Chưa có mô tả.</p>
      ) : (
        <Markdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, sanitizeSchema]]} components={components}>
          {description}
        </Markdown>
      )}
    </div>
  )
}

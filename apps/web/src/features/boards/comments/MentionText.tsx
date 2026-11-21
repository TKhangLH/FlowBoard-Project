import type { ReactNode } from 'react'
import type { CommentMention } from './comment'

export function MentionText({ content, mentions = [] }: { content: string; mentions?: CommentMention[] }) {
  const nodes: ReactNode[] = []
  let end = 0
  for (const mention of [...mentions].sort((a, b) => a.start - b.start)) {
    if (mention.start < end || mention.end <= mention.start || mention.end > content.length
      || !content.slice(mention.start, mention.end).startsWith('@')) continue
    nodes.push(content.slice(end, mention.start))
    nodes.push(<span key={`${mention.start}:${mention.end}`} data-mention-active={mention.isActive}
      className={mention.isActive ? 'rounded bg-indigo-500/20 text-indigo-400' : 'rounded bg-gray-500/10 text-gray-400'}>
      {content.slice(mention.start, mention.end)}
    </span>)
    end = mention.end
  }
  nodes.push(content.slice(end))
  return <>{nodes}</>
}

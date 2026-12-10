import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useAuthStore } from '../../auth/stores/useAuthStore'
import { commentErrorMessage, type MentionSuggestion } from './comment'
import { commentApi, getCommentSessionRevision } from './commentApi'
import { changeMentionDraft, mentionQuery, type MentionDraft, type MentionEditRange } from './mention'
import { MentionText } from './MentionText'

interface Props {
  cardId: string
  draft: MentionDraft
  onChange: (draft: MentionDraft) => void
  disabled?: boolean
  rows: number
  label: string
  placeholder?: string
  autoFocus?: boolean
  onFocus?: () => void
}

const subscribeSession = (listener: () => void) => useAuthStore.subscribe(listener)
const emptySuggestions: MentionSuggestion[] = []

export function MentionInput({ cardId, draft, onChange, disabled, rows, label, placeholder, autoFocus, onFocus }: Props) {
  const input = useRef<HTMLTextAreaElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const listbox = useRef<HTMLUListElement>(null)
  const selection = useRef<MentionEditRange | undefined>(undefined)
  const composing = useRef(false)
  const [isComposing, setIsComposing] = useState(false)
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  const [placement, setPlacement] = useState({ above: false, maxHeight: 192 })
  const [response, setResponse] = useState<{ scope: object; items: MentionSuggestion[]; error?: string } | null>(null)
  const revision = useSyncExternalStore(subscribeSession, getCommentSessionRevision)
  const user = useAuthStore(s => s.user)
  const authenticated = useAuthStore(s => s.isAuthenticated)
  const id = useId()
  const query = focused && !disabled && !dismissed && !isComposing && user && authenticated
    ? mentionQuery(draft, caret) : null
  const queryText = query?.query
  const queryStart = query?.start
  const queryEnd = query?.end
  const scope = useMemo(() => ({ cardId, queryText, queryStart, queryEnd, revision, disabled }),
    [cardId, queryText, queryStart, queryEnd, revision, disabled])
  const items = response?.scope === scope ? response.items : emptySuggestions
  const error = response?.scope === scope ? response.error : undefined
  const state = response?.scope !== scope ? 'loading' : error ? 'error' : 'ready'
  const open = queryText !== undefined

  useEffect(() => {
    const element = input.current
    if (!element) return
    // React's beforeinput polyfill can expose textInput without inputType.
    // Listen to the browser event to retain word deletion and mobile input intent.
    const beforeInput = (event: InputEvent) => {
      selection.current = { start: element.selectionStart, end: element.selectionEnd, inputType: event.inputType }
    }
    element.addEventListener('beforeinput', beforeInput)
    return () => element.removeEventListener('beforeinput', beforeInput)
  }, [])

  useEffect(() => {
    if (!open) return
    let frame = 0
    const measure = () => {
      const element = input.current
      if (!element) return
      const anchor = element.getBoundingClientRect()
      let top = 0
      let bottom = window.innerHeight
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (!/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowY)) continue
        const bounds = parent.getBoundingClientRect()
        top = Math.max(top, bounds.top + parent.clientTop)
        bottom = Math.min(bottom, bounds.top + parent.clientTop + parent.clientHeight)
      }
      const below = bottom - anchor.bottom - 8
      const above = anchor.top - top - 8
      const next = { above: below < 192 && above > below, maxHeight: Math.max(0, Math.min(192, Math.max(below, above))) }
      setPlacement(previous => previous.above === next.above && previous.maxHeight === next.maxHeight ? previous : next)
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    schedule()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    if (input.current) observer?.observe(input.current)
    document.addEventListener('scroll', schedule, true)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      document.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
    }
  }, [open, rows])

  useEffect(() => {
    const option = listbox.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    const viewport = listbox.current?.parentElement
    if (!option || !viewport) return
    const bounds = option.getBoundingClientRect()
    const frame = viewport.getBoundingClientRect()
    if (bounds.top < frame.top) viewport.scrollTop -= frame.top - bounds.top
    else if (bounds.bottom > frame.bottom) viewport.scrollTop += bounds.bottom - frame.bottom
  }, [active, items, placement.above, placement.maxHeight])

  useEffect(() => {
    if (queryText === undefined) return
    const controller = new AbortController()
    let current = true
    const timer = setTimeout(() => {
      commentApi.getMentionSuggestions(cardId, queryText, controller.signal).then(result => {
        if (!current) return
        setResponse({ scope, items: result })
        setActive(0)
      }).catch(reason => {
        if (!current) return
        setResponse({ scope, items: [], error: commentErrorMessage(reason) })
      })
    }, 250)
    return () => { current = false; clearTimeout(timer); controller.abort() }
  }, [cardId, queryText, scope])

  const choose = (member: MentionSuggestion) => {
    if (!query || composing.current) return
    const text = `@${member.fullName}`
    const content = draft.content.slice(0, query.start) + text + ' ' + draft.content.slice(query.end)
    const next = changeMentionDraft(draft, content, { start: query.start, end: query.end })
    next.mentions.push({ userId: member.id, displayName: member.fullName, start: query.start,
      end: query.start + text.length, isActive: true })
    onChange(next)
    setDismissed(true)
    const position = query.start + text.length + 1
    setCaret(position)
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(position, position) })
  }

  // Both layers have identical typography, padding and wrapping; only the textarea scrolls.
  const typography = { font: 'inherit', letterSpacing: 'inherit', lineHeight: 'inherit', overflowWrap: 'break-word' as const }
  return <div className="relative min-w-0">
    <div aria-hidden="true" ref={backdrop} className="label-input pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap"
      style={{ ...typography, margin: 0 }}>
      <MentionText content={draft.content} mentions={draft.mentions} />{ '\n' }
    </div>
    <textarea ref={input} rows={rows} className="label-input relative resize-none placeholder:text-[var(--clr-text-muted)]" autoFocus={autoFocus}
      style={{ ...typography, margin: 0, background: 'transparent', color: 'transparent', caretColor: 'var(--clr-text)' }}
      disabled={disabled} value={draft.content} aria-label={label} placeholder={placeholder}
      role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={Boolean(query)}
      aria-controls={query ? id : undefined}
      aria-activedescendant={query && state === 'ready' && items[active] ? `${id}-${active}` : undefined}
      onFocus={() => { setFocused(true); onFocus?.() }}
      onBlur={() => setFocused(false)}
      onScroll={event => {
        if (backdrop.current) { backdrop.current.scrollTop = event.currentTarget.scrollTop; backdrop.current.scrollLeft = event.currentTarget.scrollLeft }
      }}
      onSelect={event => {
        setCaret(event.currentTarget.selectionStart === event.currentTarget.selectionEnd ? event.currentTarget.selectionStart : -1)
        selection.current = { start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd }
      }}
      onChange={event => {
        onChange(changeMentionDraft(draft, event.target.value, selection.current))
        selection.current = undefined
        setCaret(event.target.selectionStart)
        setDismissed(false)
      }}
      onCompositionStart={() => { composing.current = true; setIsComposing(true) }}
      onCompositionEnd={event => {
        composing.current = false; setIsComposing(false); setCaret(event.currentTarget.selectionStart); setDismissed(false)
      }}
      onKeyDown={event => {
        // Keep deletion location even when repeated characters make a text diff ambiguous.
        const { selectionStart: start, selectionEnd: end } = event.currentTarget
        if (event.key === 'Backspace' || event.key === 'Delete') {
          selection.current = { start, end, inputType: event.key === 'Backspace' ? 'deleteContentBackward' : 'deleteContentForward' }
        }
        if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 || !query) return
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setDismissed(true) }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          if (items.length) setActive(previous => (previous + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
        }
        if (event.key === 'Enter') {
          event.preventDefault(); event.stopPropagation()
          if (state === 'ready' && items[active]) choose(items[active])
        }
      }} />
    {query && <div className="absolute z-30 w-full overflow-auto rounded-lg border p-1 shadow-lg"
      style={{ background: 'var(--clr-surface-input)', borderColor: 'var(--clr-border-subtle)',
        maxHeight: placement.maxHeight, ...(placement.above ? { bottom: '100%', marginBottom: 4 } : { top: '100%', marginTop: 4 }) }}>
      <div role="status" aria-live="polite" className="text-sm">
        {state === 'loading' && <span className="sr-only">Đang tải thành viên...</span>}
        {state === 'error' && error}
        {state === 'ready' && !items.length && 'Không tìm thấy thành viên'}
      </div>
      <ul ref={listbox} id={id} role="listbox" aria-label="Thành viên Board">
        {state === 'ready' && items.map((member, index) => <li key={member.id} id={`${id}-${index}`}
          role="option" aria-selected={active === index}
          className={`cursor-pointer rounded px-2 py-1 text-sm ${active === index ? 'bg-indigo-500/20' : ''}`}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(member)}>
          {member.fullName}<span className="ml-2 text-xs opacity-60">{member.id.slice(-8)}</span>
        </li>)}
      </ul>
    </div>}
  </div>
}

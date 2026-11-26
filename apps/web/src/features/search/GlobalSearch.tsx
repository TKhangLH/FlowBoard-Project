import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Search, X } from 'lucide-react'
import { useAuthStore } from '../auth/stores/useAuthStore'
import { searchConfig } from './searchConfig'
import { useGlobalSearch } from './useGlobalSearch'
import { searchItemKey, type SearchItem } from './searchSchema'
import { navigateSearchItem } from './searchNavigation'
import { searchSessionRevision, subscribeSearchSession } from './searchSession'
import './search.css'

export function GlobalSearch() {
  const authenticated = useAuthStore(state => state.isAuthenticated)
  const revision = useSyncExternalStore(subscribeSearchSession, searchSessionRevision)
  return searchConfig.enabled && authenticated ? <SearchControl key={revision} /> : null
}

function SearchControl() {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const composing = useRef(false)
  const id = useId()
  const search = useGlobalSearch(open)
  const resetSearch = search.reset
  const boards = search.result?.items.filter(item => item.type === 'board') ?? []
  const cards = search.result?.items.filter(item => item.type === 'card') ?? []
  const items = [...boards, ...cards]
  const activeIndex = items.findIndex(item => searchItemKey(item) === active)
  const optionId = (item: SearchItem) => `${id}-${searchItemKey(item)}`
  const focusSearch = () => { setOpen(true); input.current?.focus() }
  const close = (restore = false) => {
    resetSearch()
    setActive(null)
    if (restore) {
      if (trigger.current && getComputedStyle(trigger.current).display !== 'none') trigger.current.focus()
      else input.current?.focus()
    }
    setOpen(false)
  }
  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || composing.current || event.keyCode === 229
        || document.querySelector('dialog[open], [aria-modal="true"]')) return
      const target = event.target instanceof Element ? event.target : null
      const editable = target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
      if (editable && target !== input.current) return
      const slash = event.key === '/' && !editable && !event.ctrlKey && !event.metaKey && !event.altKey
      const command = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey
      if (slash || command) { event.preventDefault(); setOpen(true); input.current?.focus() }
    }
    const start = () => { composing.current = true }
    const end = () => { composing.current = false }
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) { resetSearch(); setOpen(false); setActive(null) }
    }
    document.addEventListener('keydown', keydown)
    document.addEventListener('compositionstart', start)
    document.addEventListener('compositionend', end)
    document.addEventListener('pointerdown', outside)
    return () => {
      document.removeEventListener('keydown', keydown)
      document.removeEventListener('compositionstart', start)
      document.removeEventListener('compositionend', end)
      document.removeEventListener('pointerdown', outside)
    }
  }, [resetSearch])
  useEffect(() => {
    if (active) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [active, id])
  const select = (item: SearchItem) => { close(); navigateSearchItem(item) }
  const renderGroup = (label: string, group: SearchItem[]) => group.length > 0 && (
    <div role="group" aria-label={label}>
      <div className="search-group" aria-hidden="true">{label}</div>
      {group.map(item => <div key={searchItemKey(item)} id={optionId(item)} role="option"
        aria-selected={searchItemKey(item) === active} className="search-option"
        onPointerMove={() => setActive(searchItemKey(item))}
        onMouseDown={event => event.preventDefault()} onClick={() => select(item)}>
        <span className="search-title">{item.type === 'board' ? item.name : item.title}</span>
        {item.type === 'card' && <span className="search-context">{item.boardName} / {item.listName}</span>}
        {item.descriptionSnippet && <span className="search-snippet">{item.descriptionSnippet}</span>}
      </div>)}
    </div>
  )
  const count = [...search.query].length
  const hint = count < 2 ? 'Nhập ít nhất 2 ký tự để tìm kiếm.' : 'Từ khóa phải có 2–100 ký tự và không chứa ký tự NUL.'
  return <div ref={root} className="global-search" onKeyDown={event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing && !composing.current && event.keyCode !== 229) {
      event.preventDefault(); event.stopPropagation(); close(true)
    }
  }} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) close()
  }}>
    <button ref={trigger} type="button" className="search-trigger" aria-label="Mở tìm kiếm toàn hệ thống"
      aria-expanded={open} aria-controls={`${id}-panel`} onClick={focusSearch}><Search size={18} aria-hidden="true" /></button>
    <div id={`${id}-panel`} className={`search-panel ${open ? 'search-panel--open' : ''}`}>
      <div className="search-input-wrap">
        <Search size={16} aria-hidden="true" />
        <input ref={input} role="combobox" aria-label="Tìm kiếm toàn hệ thống" autoComplete="off"
          aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-results` : undefined}
          aria-activedescendant={open && activeIndex >= 0 ? optionId(items[activeIndex]) : undefined}
          aria-describedby={open ? `${id}-status` : undefined} placeholder="Tìm Board, thẻ…" value={search.input}
          onFocus={() => setOpen(true)} onChange={event => { setOpen(true); setActive(null); search.setInput(event.target.value) }}
          onCompositionStart={() => { composing.current = true; search.setComposing(true); setActive(null) }}
          onCompositionEnd={event => { composing.current = false; search.setInput(event.currentTarget.value); search.setComposing(false) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault(); setOpen(true)
              if (items.length) {
                const index = activeIndex < 0 ? (event.key === 'ArrowDown' ? 0 : items.length - 1)
                  : (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
                setActive(searchItemKey(items[index]))
              }
            }
            if (event.key === 'Enter' && open && activeIndex >= 0) { event.preventDefault(); select(items[activeIndex]) }
          }} />
        <button type="button" aria-label="Đóng tìm kiếm" className="search-close" onClick={() => close(true)}><X size={16} /></button>
      </div>
      {open && <div className="search-dropdown">
        <p id={`${id}-status`} role="status" className="search-status">
          {search.composing ? 'Đang nhập từ khóa…' : !search.valid ? hint
            : search.status === 'loading' ? 'Đang tìm…'
              : search.status === 'error' ? 'Không thể tìm kiếm. Vui lòng thử lại.'
                : search.result ? search.result.pagination.total === 0 ? 'Không tìm thấy kết quả.'
                  : `${search.result.pagination.total} kết quả` : 'Đang chờ tìm kiếm…'}
        </p>
        <div id={`${id}-results`} role="listbox" aria-label="Kết quả tìm kiếm" aria-busy={search.status === 'loading'} className="search-results">
          {renderGroup('Board', boards)}{renderGroup('Thẻ', cards)}
        </div>
        {search.status === 'error' && <button type="button" className="search-action" onClick={search.retry}>Thử lại</button>}
        {search.result && search.result.pagination.page < search.result.pagination.totalPages && search.status !== 'error'
          && <button type="button" className="search-action" disabled={search.status === 'loading'} onClick={search.loadMore}>
            {search.status === 'loading' ? 'Đang tải…' : 'Tải thêm'}
          </button>}
      </div>}
    </div>
  </div>
}

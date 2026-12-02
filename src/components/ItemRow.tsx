import { useEffect, useRef, useState } from 'react'
import type { Item } from '../lib/types'

interface Props {
  item: Item
  checkedByName?: string
  /** Changes to a new number to scroll this row into view and flash it. */
  flash?: number
  onToggle: (item: Item) => void
  onRename: (item: Item, title: string) => void
  onDelete: (item: Item) => void
}

export function ItemRow({ item, checkedByName, flash, onToggle, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.title)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  useEffect(() => {
    const row = rowRef.current
    if (!flash || !row) return
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const highlight = getComputedStyle(row).getPropertyValue('--flash').trim() || 'rgb(47 111 228 / 0.25)'
    row.animate([{ backgroundColor: highlight }, { backgroundColor: highlight, offset: 0.4 }, {}], {
      duration: 1600,
      easing: 'ease-out',
    })
  }, [flash])

  const save = () => {
    setEditing(false)
    const t = draft.trim()
    if (t && t !== item.title) onRename(item, t)
    else setDraft(item.title)
  }

  return (
    <li ref={rowRef} className={`item-row${item.checked ? ' is-checked' : ''}`}>
      <button
        type="button"
        className="check"
        role="checkbox"
        aria-checked={item.checked}
        aria-label={item.checked ? `Uncheck ${item.title}` : `Check ${item.title}`}
        onClick={() => onToggle(item)}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {editing ? (
        <form
          className="item-edit"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDraft(item.title)
                setEditing(false)
              }
            }}
            enterKeyHint="done"
            maxLength={500}
            aria-label="Item name"
          />
          <button
            type="button"
            className="icon-button danger"
            aria-label={`Delete ${item.title}`}
            // onMouseDown fires before the input's blur, so the tap isn't lost.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setEditing(false)
              onDelete(item)
            }}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </form>
      ) : (
        <button type="button" className="item-title" onClick={() => {
            setDraft(item.title)
            setEditing(true)
          }}>
          <span className="item-text">{item.title}</span>
          {item.checked && checkedByName && <span className="item-meta">✓ {checkedByName}</span>}
        </button>
      )}
    </li>
  )
}

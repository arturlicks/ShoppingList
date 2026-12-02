import { useMemo, useRef, useState, type FormEvent } from 'react'
import { findExactItem, findSimilarItems } from '../lib/matchItems'
import type { Item } from '../lib/types'

interface Props {
  items: Item[]
  /** Create a new item. */
  onAdd: (title: string) => void | Promise<unknown>
  /** Use an existing item instead of creating a duplicate. */
  onReuse: (item: Item) => void
}

/**
 * The "Add an item" field on a list. While you type it suggests items already
 * on the list (open or completed), and submitting a name that already exists
 * reuses that item instead of adding a second one.
 */
export function ItemAddBox({ items, onAdd, onReuse }: Props) {
  const [value, setValue] = useState('')
  const [dismissed, setDismissed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const suggestions = useMemo(() => findSimilarItems(items, value), [items, value])
  const exact = useMemo(() => findExactItem(items, value), [items, value])
  const showSuggestions = !dismissed && suggestions.length > 0

  const reuse = (item: Item) => {
    setValue('')
    onReuse(item)
    inputRef.current?.focus()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (!v) return
    if (exact) {
      reuse(exact)
      return
    }
    setValue('')
    void onAdd(v)
  }

  return (
    <div className="add-box">
      <form className="add-form" onSubmit={submit}>
        <span className="add-plus" aria-hidden="true">+</span>
        <input
          ref={inputRef}
          className="add-input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            setDismissed(false)
          }}
          onKeyDown={(e) => e.key === 'Escape' && setDismissed(true)}
          placeholder="Add an item"
          aria-label="Add an item"
          enterKeyHint="done"
          maxLength={500}
          autoComplete="off"
          aria-controls={showSuggestions ? 'item-suggestions' : undefined}
          aria-expanded={showSuggestions}
        />
        {value.trim() && (
          <button type="submit" className="add-button">
            {exact ? (exact.checked ? 'Add back' : 'Show') : 'Add'}
          </button>
        )}
      </form>

      {showSuggestions && (
        <ul id="item-suggestions" className="suggestions" aria-label="Already on this list">
          {suggestions.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="suggestion"
                // Keep the keyboard open: don't let the tap blur the input first.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => reuse(item)}
              >
                <span className={`suggestion-title${item.checked ? ' is-checked' : ''}`}>{item.title}</span>
                <span className={`suggestion-action${item.checked ? '' : ' muted'}`}>
                  {item.checked ? '↺ Add back' : 'On the list'}
                </span>
              </button>
            </li>
          ))}
          {!exact && (
            <li>
              <button
                type="button"
                className="suggestion suggestion-new"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const v = value.trim()
                  setValue('')
                  void onAdd(v)
                  inputRef.current?.focus()
                }}
              >
                <span className="suggestion-title">
                  Add “{value.trim()}” as new
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

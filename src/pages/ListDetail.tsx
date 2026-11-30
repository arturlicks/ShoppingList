import { useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { AddItemInput } from '../components/AddItemInput'
import { ErrorBanner } from '../components/ErrorBanner'
import { Header } from '../components/Header'
import { ItemRow } from '../components/ItemRow'
import { Spinner } from '../components/Spinner'
import { useList } from '../hooks/useList'
import { useListItems } from '../hooks/useListItems'
import { sortItems } from '../lib/mergeItemEvent'
import type { Item } from '../lib/types'

export function ListDetail() {
  const { id = '' } = useParams()
  const { list, members, gone, loading: listLoading, error: listError, clearError: clearListError } = useList(id)
  const { items, loading, error, clearError, addItem, updateItem, deleteItem, clearCompleted } = useListItems(id)
  const [showDone, setShowDone] = useState(true)

  const { open, done } = useMemo(() => sortItems(items), [items])
  const names = useMemo(() => new Map(members.map((m) => [m.user_id, m.display_name])), [members])

  if (gone) return <Navigate to="/" replace />

  const toggle = (item: Item) => void updateItem(item.id, { checked: !item.checked })
  const rename = (item: Item, title: string) => void updateItem(item.id, { title })
  const remove = (item: Item) => void deleteItem(item.id)

  return (
    <>
      <Header
        back="/"
        title={list?.name ?? ''}
        action={
          <Link to={`/list/${id}/settings`} className="icon-button" aria-label="Share and list settings">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path
                d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM19 8v6M22 11h-6"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {members.length > 1 && <span className="badge">{members.length}</span>}
          </Link>
        }
      />
      <main className="page">
        <ErrorBanner message={error} onClose={clearError} />
        <ErrorBanner message={listError} onClose={clearListError} />
        <AddItemInput placeholder="Add an item" onAdd={addItem} />
        {loading || listLoading ? (
          <Spinner />
        ) : (
          <>
            {open.length === 0 && done.length === 0 && <p className="empty">Nothing here yet. Add your first item above.</p>}
            {open.length === 0 && done.length > 0 && <p className="empty">All done! 🎉</p>}
            <ul className="items">
              {open.map((item) => (
                <ItemRow key={item.id} item={item} onToggle={toggle} onRename={rename} onDelete={remove} />
              ))}
            </ul>
            {done.length > 0 && (
              <section className="done-section">
                <div className="done-header">
                  <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
                    <span className={`chevron${showDone ? ' open' : ''}`} aria-hidden="true">
                      ›
                    </span>
                    Completed <span className="muted">{done.length}</span>
                  </button>
                  {showDone && (
                    <button
                      type="button"
                      className="link-button small"
                      onClick={() => {
                        if (window.confirm(`Delete ${done.length} completed item${done.length === 1 ? '' : 's'}?`)) void clearCompleted()
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                {showDone && (
                  <ul className="items">
                    {done.map((item) => (
                      <ItemRow
                        key={item.id}
                        item={item}
                        checkedByName={members.length > 1 && item.checked_by ? names.get(item.checked_by) : undefined}
                        onToggle={toggle}
                        onRename={rename}
                        onDelete={remove}
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </>
  )
}

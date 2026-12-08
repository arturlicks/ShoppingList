import type { Item } from './types'

export type ItemEvent =
  | { eventType: 'INSERT' | 'UPDATE'; new: Item }
  | { eventType: 'DELETE'; old: Partial<Item> & { id?: string } }

/**
 * Apply one realtime change to the local item list. Pure, so it can be tested.
 * - INSERT/UPDATE upsert by id (rows for other lists are ignored).
 * - DELETE removes by id (Supabase only sends the primary key for deletes under RLS).
 * Returns the same array instance when nothing changed, so React can skip re-renders.
 */
export function mergeItemEvent(items: Item[], event: ItemEvent, listId: string): Item[] {
  if (event.eventType === 'DELETE') {
    const id = event.old.id
    if (!id || !items.some((i) => i.id === id)) return items
    return items.filter((i) => i.id !== id)
  }

  const row = event.new
  if (row.list_id !== listId) {
    // Moved out of this list (or not ours): drop it if we had it.
    return items.some((i) => i.id === row.id) ? items.filter((i) => i.id !== row.id) : items
  }
  const index = items.findIndex((i) => i.id === row.id)
  if (index === -1) return [...items, row]
  const current = items[index]
  // Ignore stale echoes (an older version arriving after a newer one).
  if (current.updated_at > row.updated_at) return items
  const next = items.slice()
  next[index] = row
  return next
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Alphabetical by title (case- and accent-insensitive), with id as a stable tie-breaker. */
function byTitle(a: Item, b: Item): number {
  return collator.compare(a.title.trim(), b.title.trim()) || a.id.localeCompare(b.id)
}

/** Open items first, then completed items; each group sorted alphabetically by title. */
export function sortItems(items: Item[]): { open: Item[]; done: Item[] } {
  const open = items.filter((i) => !i.checked).sort(byTitle)
  const done = items.filter((i) => i.checked).sort(byTitle)
  return { open, done }
}

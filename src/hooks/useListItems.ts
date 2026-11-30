import { useCallback, useEffect, useRef, useState } from 'react'
import { mergeItemEvent, type ItemEvent } from '../lib/mergeItemEvent'
import { errorMessage, supabase } from '../lib/supabase'
import type { Item } from '../lib/types'
import { uuid } from '../lib/uuid'
import { useAppFocus } from './useAppFocus'

const ITEM_COLUMNS = 'id, list_id, title, note, checked, checked_by, checked_at, position, created_by, created_at, updated_at'

/**
 * Items of one list, kept live via Supabase Realtime, with optimistic writes.
 *
 * While an item has a write in flight, realtime events for it are buffered rather
 * than applied (so the UI doesn't flicker back to the old value). When the last
 * write settles, the server's row and any buffered event are merged, newest wins.
 */
export function useListItems(listId: string) {
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const pending = useRef(new Map<string, number>())
  const buffered = useRef(new Map<string, ItemEvent>())

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('items').select(ITEM_COLUMNS).eq('list_id', listId)
    if (error) {
      setError(errorMessage(error))
    } else {
      // Keep local optimistic versions of items with writes in flight.
      setItems((current) => {
        const inFlight = current.filter((i) => pending.current.has(i.id))
        const fresh = (data as Item[]).filter((i) => !pending.current.has(i.id))
        return [...fresh, ...inFlight]
      })
      setError(null)
    }
    setLoading(false)
  }, [listId])

  const applyEvent = useCallback(
    (event: ItemEvent) => {
      const id = event.eventType === 'DELETE' ? event.old.id : event.new.id
      if (id && pending.current.has(id)) {
        buffered.current.set(id, event)
        return
      }
      setItems((current) => mergeItemEvent(current, event, listId))
    },
    [listId],
  )

  useEffect(() => {
    const channel = supabase
      .channel(`items:${listId}:${uuid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'items', filter: `list_id=eq.${listId}` }, (p) =>
        applyEvent({ eventType: 'INSERT', new: p.new as Item }),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'items', filter: `list_id=eq.${listId}` }, (p) =>
        applyEvent({ eventType: 'UPDATE', new: p.new as Item }),
      )
      // Supabase can't filter DELETE events; we match them by id against our items.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'items' }, (p) =>
        applyEvent({ eventType: 'DELETE', old: p.old as Partial<Item> }),
      )
      .subscribe((status) => {
        // (Re)load on every successful (re)subscribe to cover the gap before it.
        if (status === 'SUBSCRIBED') void load()
      })
    // Fetch right away rather than waiting for the realtime handshake.
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [listId, load, applyEvent])

  useAppFocus(load)

  /** Track an in-flight write for `id`; returns a function to call when it settles. */
  const begin = useCallback((id: string) => {
    pending.current.set(id, (pending.current.get(id) ?? 0) + 1)
    return (serverRow: Item | null, revert?: () => void) => {
      const left = (pending.current.get(id) ?? 1) - 1
      if (left > 0) {
        pending.current.set(id, left)
        return
      }
      pending.current.delete(id)
      const event = buffered.current.get(id)
      buffered.current.delete(id)
      if (revert) revert()
      setItems((current) => {
        let next = current
        if (serverRow) next = mergeItemEvent(next, { eventType: 'UPDATE', new: serverRow }, listId)
        if (event) next = mergeItemEvent(next, event, listId)
        return next
      })
    }
  }, [listId])

  const addItem = useCallback(
    async (title: string) => {
      const trimmed = title.trim()
      if (!trimmed) return
      const id = uuid()
      const now = new Date().toISOString()
      const optimistic: Item = {
        id,
        list_id: listId,
        title: trimmed,
        note: null,
        checked: false,
        checked_by: null,
        checked_at: null,
        position: Date.now() / 1000,
        created_by: null,
        created_at: now,
        updated_at: '', // any server version is newer
      }
      setItems((current) => [...current, optimistic])
      const settle = begin(id)
      const { data, error } = await supabase
        .from('items')
        .insert({ id, list_id: listId, title: trimmed })
        .select(ITEM_COLUMNS)
        .single()
      if (error) {
        setError(errorMessage(error))
        settle(null, () => setItems((current) => current.filter((i) => i.id !== id)))
      } else {
        settle(data as Item)
      }
    },
    [listId, begin],
  )

  const updateItem = useCallback(
    async (id: string, patch: Partial<Pick<Item, 'title' | 'note' | 'checked' | 'position'>>) => {
      let previous: Item | undefined
      setItems((current) =>
        current.map((i) => {
          if (i.id !== id) return i
          previous = i
          const optimistic = { ...i, ...patch }
          if (patch.checked === true && !i.checked) optimistic.checked_at = new Date().toISOString()
          return optimistic
        }),
      )
      const settle = begin(id)
      const { data, error } = await supabase.from('items').update(patch).eq('id', id).select(ITEM_COLUMNS).maybeSingle()
      if (error) {
        setError(errorMessage(error))
        settle(null, () => setItems((current) => current.map((i) => (i.id === id && previous ? previous : i))))
      } else if (!data) {
        // Someone else deleted it meanwhile.
        settle(null, () => setItems((current) => current.filter((i) => i.id !== id)))
      } else {
        settle(data as Item)
      }
    },
    [begin],
  )

  const deleteItem = useCallback(async (id: string) => {
    let removed: Item | undefined
    setItems((current) => {
      removed = current.find((i) => i.id === id)
      return current.filter((i) => i.id !== id)
    })
    const { error } = await supabase.from('items').delete().eq('id', id)
    if (error) {
      setError(errorMessage(error))
      if (removed) setItems((current) => [...current, removed!])
    }
  }, [])

  const clearCompleted = useCallback(async () => {
    let removed: Item[] = []
    setItems((current) => {
      removed = current.filter((i) => i.checked)
      return current.filter((i) => !i.checked)
    })
    const { error } = await supabase.from('items').delete().eq('list_id', listId).eq('checked', true)
    if (error) {
      setError(errorMessage(error))
      setItems((current) => [...current, ...removed])
    }
  }, [listId])

  return { items, loading, error, clearError: () => setError(null), reload: load, addItem, updateItem, deleteItem, clearCompleted }
}

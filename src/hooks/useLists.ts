import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import type { List, ListSummary } from '../lib/types'
import { uuid } from '../lib/uuid'
import { useAppFocus } from './useAppFocus'
import { useAuth } from './useAuth'

interface ListRow extends List {
  open: { count: number }[]
  members: { count: number }[]
}

/** All lists the signed-in user is a member of, with open-item counts, kept live. */
export function useLists() {
  const { userId } = useAuth()
  const [lists, setLists] = useState<ListSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const reloadTimer = useRef<number | undefined>(undefined)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('lists')
      .select('id, name, owner_id, created_at, updated_at, open:items(count), members:list_members(count)')
      .eq('open.checked', false)
      .order('created_at', { ascending: true })
    if (error) {
      setError(errorMessage(error))
    } else {
      setLists(
        (data as unknown as ListRow[]).map(({ open, members, ...list }) => ({
          ...list,
          open_count: open[0]?.count ?? 0,
          member_count: members[0]?.count ?? 1,
        })),
      )
      setError(null)
    }
    setLoading(false)
  }, [])

  // Many events can arrive at once (e.g. "clear completed"); coalesce reloads.
  const scheduleReload = useCallback(() => {
    window.clearTimeout(reloadTimer.current)
    reloadTimer.current = window.setTimeout(() => void load(), 300)
  }, [load])

  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel(`lists:${userId}:${uuid()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'list_members', filter: `user_id=eq.${userId}` }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'list_members' }, (p) => {
        if ((p.old as { user_id?: string }).user_id === userId) scheduleReload()
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lists' }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'lists' }, (p) => {
        const id = (p.old as { id?: string }).id
        setLists((current) => current.filter((l) => l.id !== id))
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'items' }, scheduleReload)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'items' }, scheduleReload)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'items' }, scheduleReload)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void load()
      })
    // Fetch right away rather than waiting for the realtime handshake.
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
    return () => {
      window.clearTimeout(reloadTimer.current)
      void supabase.removeChannel(channel)
    }
  }, [userId, load, scheduleReload])

  useAppFocus(load)

  const createList = useCallback(async (name: string): Promise<string | null> => {
    const trimmed = name.trim()
    if (!trimmed) return null
    const { data, error } = await supabase.from('lists').insert({ name: trimmed }).select('id').single()
    if (error) {
      setError(errorMessage(error))
      return null
    }
    void load()
    return data.id as string
  }, [load])

  return { lists, loading, error, clearError: () => setError(null), reload: load, createList }
}

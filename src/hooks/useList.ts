import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import type { List, Member } from '../lib/types'
import { uuid } from '../lib/uuid'
import { useAppFocus } from './useAppFocus'
import { useAuth } from './useAuth'

interface MemberRow {
  list_id: string
  user_id: string
  role: Member['role']
  joined_at: string
  notify: boolean
  profile: { display_name: string } | null
}

/**
 * One list plus its members, kept live. `gone` turns true when the list is
 * deleted or the current user is removed from it.
 */
export function useList(listId: string) {
  const { userId } = useAuth()
  const [list, setList] = useState<List | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [loading, setLoading] = useState(true)
  const [gone, setGone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [listRes, membersRes] = await Promise.all([
      supabase.from('lists').select('id, name, owner_id, created_at, updated_at').eq('id', listId).maybeSingle(),
      supabase
        .from('list_members')
        .select('list_id, user_id, role, joined_at, notify, profile:profiles(display_name)')
        .eq('list_id', listId)
        .order('joined_at', { ascending: true }),
    ])
    if (listRes.error || membersRes.error) {
      setError(errorMessage(listRes.error ?? membersRes.error))
    } else if (!listRes.data) {
      setGone(true)
    } else {
      setList(listRes.data as List)
      setMembers(
        (membersRes.data as unknown as MemberRow[]).map(({ profile, ...m }) => ({
          ...m,
          display_name: profile?.display_name || 'Someone',
        })),
      )
      setError(null)
    }
    setLoading(false)
  }, [listId])

  useEffect(() => {
    const channel = supabase
      .channel(`list:${listId}:${uuid()}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lists', filter: `id=eq.${listId}` }, (p) =>
        setList(p.new as List),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'lists' }, (p) => {
        if ((p.old as { id?: string }).id === listId) setGone(true)
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'list_members', filter: `list_id=eq.${listId}` }, () =>
        void load(),
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'list_members' }, (p) => {
        const old = p.old as { list_id?: string; user_id?: string }
        if (old.list_id !== listId) return
        if (old.user_id === userId) setGone(true)
        else void load()
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void load()
      })
    // Fetch right away rather than waiting for the realtime handshake.
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [listId, userId, load])

  useAppFocus(load)

  const rename = useCallback(
    async (name: string) => {
      const trimmed = name.trim()
      if (!trimmed) return
      const { error } = await supabase.from('lists').update({ name: trimmed }).eq('id', listId)
      if (error) setError(errorMessage(error))
      else setList((l) => (l ? { ...l, name: trimmed } : l))
    },
    [listId],
  )

  const deleteList = useCallback(async () => {
    const { error } = await supabase.from('lists').delete().eq('id', listId)
    if (error) {
      setError(errorMessage(error))
      return false
    }
    return true
  }, [listId])

  const removeMember = useCallback(
    async (memberId: string) => {
      const { error } = await supabase.from('list_members').delete().eq('list_id', listId).eq('user_id', memberId)
      if (error) {
        setError(errorMessage(error))
        return false
      }
      setMembers((current) => current.filter((m) => m.user_id !== memberId))
      return true
    },
    [listId],
  )

  const createInvite = useCallback(async (): Promise<string | null> => {
    const { data, error } = await supabase.rpc('create_invite', { p_list_id: listId })
    if (error) {
      setError(errorMessage(error))
      return null
    }
    return data as string
  }, [listId])

  /** Mute or unmute notifications about this list for the current user. */
  const setNotify = useCallback(
    async (notify: boolean) => {
      if (!userId) return
      const update = (value: boolean) =>
        setMembers((current) => current.map((m) => (m.user_id === userId ? { ...m, notify: value } : m)))
      update(notify)
      const { error } = await supabase
        .from('list_members')
        .update({ notify })
        .eq('list_id', listId)
        .eq('user_id', userId)
      if (error) {
        update(!notify)
        setError(errorMessage(error))
      }
    },
    [listId, userId],
  )

  const isOwner = !!list && list.owner_id === userId

  return { list, members, loading, gone, error, clearError: () => setError(null), isOwner, rename, deleteList, removeMember, createInvite, setNotify }
}

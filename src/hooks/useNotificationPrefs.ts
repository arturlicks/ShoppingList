import { useCallback, useEffect, useState } from 'react'
import { errorMessage, supabase } from '../lib/supabase'
import type { NotificationPrefs } from '../lib/types'
import { useAuth } from './useAuth'

const DEFAULTS: NotificationPrefs = { on_added: true, on_checked: true, on_unchecked: true }

/** Which kinds of changes the signed-in user wants to be notified about (all devices). */
export function useNotificationPrefs() {
  const { userId } = useAuth()
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULTS)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase
      .from('notification_prefs')
      .select('on_added, on_checked, on_unchecked')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(errorMessage(error))
        else setPrefs(data ?? DEFAULTS)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const update = useCallback(
    async (patch: Partial<NotificationPrefs>) => {
      if (!userId) return
      const previous = prefs
      const next = { ...prefs, ...patch }
      setPrefs(next)
      const { error } = await supabase.from('notification_prefs').upsert({ user_id: userId, ...next })
      if (error) {
        setPrefs(previous)
        setError(errorMessage(error))
      }
    },
    [userId, prefs],
  )

  return { prefs, update, error, clearError: () => setError(null) }
}

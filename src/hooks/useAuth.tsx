import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { disablePush, resyncPush } from '../lib/push'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

interface AuthState {
  session: Session | null
  userId: string | null
  profile: Profile | null
  loading: boolean
  signOut: () => Promise<void>
  updateDisplayName: (name: string) => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const userId = session?.user.id ?? null

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setLoading(false)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('id, display_name')
      .eq('id', userId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setProfile(data)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => {
    if (userId) void resyncPush(userId)
  }, [userId])

  const signOut = useCallback(async () => {
    // Stop this device's notifications first, while we can still reach the server as this user.
    await disablePush().catch(() => {})
    await supabase.auth.signOut()
  }, [])

  const updateDisplayName = useCallback(
    async (name: string) => {
      if (!userId) return
      const { data, error } = await supabase
        .from('profiles')
        .update({ display_name: name })
        .eq('id', userId)
        .select('id, display_name')
        .single()
      if (error) throw error
      setProfile(data)
    },
    [userId],
  )

  const currentProfile = profile && profile.id === userId ? profile : null
  const value = useMemo(
    () => ({ session, userId, profile: currentProfile, loading, signOut, updateDisplayName }),
    [session, userId, currentProfile, loading, signOut, updateDisplayName],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// oxlint-disable-next-line react/only-export-components
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

import { useEffect, useRef } from 'react'

/**
 * Call `onFocus` when the app comes back to the foreground or the network returns.
 * iOS suspends home-screen web apps in the background and drops their WebSocket,
 * so we refetch on resume to catch anything we missed.
 */
export function useAppFocus(onFocus: () => void) {
  const ref = useRef(onFocus)
  useEffect(() => {
    ref.current = onFocus
  })

  useEffect(() => {
    const handler = () => {
      if (document.visibilityState === 'visible') ref.current()
    }
    document.addEventListener('visibilitychange', handler)
    window.addEventListener('online', handler)
    window.addEventListener('pageshow', handler)
    return () => {
      document.removeEventListener('visibilitychange', handler)
      window.removeEventListener('online', handler)
      window.removeEventListener('pageshow', handler)
    }
  }, [])
}

import { useEffect, useState } from 'react'
import { ErrorBanner } from '../components/ErrorBanner'
import { Header } from '../components/Header'
import { useAuth } from '../hooks/useAuth'
import { useNotificationPrefs } from '../hooks/useNotificationPrefs'
import { disablePush, enablePush, getPushState, type PushState } from '../lib/push'
import { errorMessage } from '../lib/supabase'
import type { NotificationPrefs } from '../lib/types'

const BLOCKED_TEXT: Partial<Record<PushState, string>> = {
  unconfigured: "Notifications aren't set up for this app yet.",
  unsupported: "This browser can't show notifications. On Android use Chrome; on iPhone use the installed app.",
  'needs-install':
    'On iPhone and iPad, notifications only work in the installed app: in Safari tap Share → Add to Home Screen, then open Lists from your home screen and come back here.',
  denied:
    'Notifications are blocked for this app. Allow them in your browser’s site settings (or the phone’s Settings → Notifications), then come back here.',
}

const EVENTS: { key: keyof NotificationPrefs; label: string }[] = [
  { key: 'on_added', label: 'An item is added' },
  { key: 'on_checked', label: 'An item is checked off' },
  { key: 'on_unchecked', label: 'An item is unchecked' },
]

export function Settings() {
  const { userId } = useAuth()
  const { prefs, update, error: prefsError, clearError } = useNotificationPrefs()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void getPushState().then((s) => {
      if (!cancelled) setState(s)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const toggle = async (on: boolean) => {
    if (!userId) return
    setBusy(true)
    setError(null)
    try {
      if (on) {
        setState(await enablePush(userId))
      } else {
        await disablePush()
        setState('off')
      }
    } catch (err) {
      setError(errorMessage(err))
      setState(await getPushState())
    } finally {
      setBusy(false)
    }
  }

  const blockedText = state ? BLOCKED_TEXT[state] : undefined
  const on = state === 'on'

  return (
    <>
      <Header back="/" title="Settings" />
      <main className="page stack-lg">
        <ErrorBanner message={error ?? prefsError} onClose={() => (error ? setError(null) : clearError())} />

        <section className="panel">
          <h2>Notifications</h2>
          <p className="muted small">
            Get a notification when someone else changes a list you share. Your own changes never notify you.
          </p>

          {state === null ? null : blockedText ? (
            <p className="info">{blockedText}</p>
          ) : (
            <label className="switch-row">
              <span>
                Notify me on this device
                <small>Each phone or browser is turned on separately.</small>
              </span>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={on}
                disabled={busy}
                onChange={(e) => void toggle(e.target.checked)}
              />
            </label>
          )}

          {on && (
            <fieldset className="choice-group">
              <legend>Notify me when</legend>
              {EVENTS.map(({ key, label }) => (
                <label key={key} className="choice">
                  <input type="checkbox" checked={prefs[key]} onChange={(e) => void update({ [key]: e.target.checked })} />
                  {label}
                </label>
              ))}
              <p className="muted small">
                These apply to all your devices. To mute a single list, open it → Share &amp; settings.
              </p>
            </fieldset>
          )}
        </section>
      </main>
    </>
  )
}

import { useRegisterSW } from 'virtual:pwa-register/react'

/** Shows a "new version" bar when a new service worker is waiting. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      // Check for updates every hour while the app is open.
      if (registration) window.setInterval(() => void registration.update(), 60 * 60 * 1000)
    },
  })

  if (!needRefresh) return null
  return (
    <div className="update-bar" role="status">
      <span>A new version is available.</span>
      <button type="button" className="primary-button small" onClick={() => void updateServiceWorker(true)}>
        Update
      </button>
      <button type="button" className="link-button" onClick={() => setNeedRefresh(false)} aria-label="Later">
        ✕
      </button>
    </div>
  )
}

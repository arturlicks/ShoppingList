// Web Push on this device: turning notifications on/off and keeping the
// server's copy of the subscription current. The notifications themselves are
// shown by public/push-sw.js.
import { supabase } from './supabase'

const VAPID_PUBLIC_KEY: string = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? ''

// Which account turned push on for this device, so a different account that
// signs in later doesn't silently inherit the subscription.
const OWNER_KEY = 'push-owner'

/**
 * - unconfigured: the app was built without a VAPID key
 * - unsupported: this browser can't receive push
 * - needs-install: iPhone/iPad, where push only works from the home-screen app
 * - denied: the person blocked notifications for this site
 * - off / on: whether this device is subscribed
 */
export type PushState = 'unconfigured' | 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

function isIos(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** Why push can't be used here, or null if it can. */
function blocker(): PushState | null {
  if (!VAPID_PUBLIC_KEY) return 'unconfigured'
  if (isIos() && !isStandalone()) return 'needs-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  return null
}

/** The active service worker registration, or null if there is none (e.g. `npm run dev`). */
async function registration(): Promise<ServiceWorkerRegistration | null> {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return null
  if (reg.active) return reg
  const timeout = new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000))
  return Promise.race([navigator.serviceWorker.ready, timeout])
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey
  if (!current) return true // browser doesn't expose it; assume it matches
  const a = new Uint8Array(current)
  return a.length === key.length && a.every((b, i) => b === key[i])
}

async function save(sub: PushSubscription, userId: string): Promise<void> {
  const json = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
  })
  if (error) throw error
  localStorage.setItem(OWNER_KEY, userId)
}

export async function getPushState(): Promise<PushState> {
  const blocked = blocker()
  if (blocked) return blocked
  if (Notification.permission === 'denied') return 'denied'
  const reg = await registration()
  if (!reg) return 'unsupported'
  const sub = await reg.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

/** Ask for permission and subscribe this device. Call it straight from a tap (iOS requires that). */
export async function enablePush(userId: string): Promise<PushState> {
  const blocked = blocker()
  if (blocked) return blocked
  // First thing, before any other await, so it still counts as part of the tap.
  const permission = await Notification.requestPermission()
  if (permission === 'denied') return 'denied'
  if (permission !== 'granted') return 'off'

  const reg = await registration()
  if (!reg) return 'unsupported'
  const key = keyBytes(VAPID_PUBLIC_KEY)
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  try {
    await save(sub, userId)
  } catch (err) {
    await sub.unsubscribe().catch(() => {})
    throw err
  }
  return 'on'
}

/** Unsubscribe this device and forget it on the server. */
export async function disablePush(): Promise<void> {
  if (blocker()) return
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe().catch(() => {})
  localStorage.removeItem(OWNER_KEY)
  if (error) throw error
}

/**
 * On sign-in / app start: if the same account subscribed this device, re-save
 * it (browsers occasionally rotate subscriptions). If another account turned it
 * on, turn it off, since notifications are opt-in per person.
 */
export async function resyncPush(userId: string): Promise<void> {
  if (blocker()) return
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  if (localStorage.getItem(OWNER_KEY) === userId && Notification.permission === 'granted') {
    await save(sub, userId).catch(() => {})
  } else {
    await sub.unsubscribe().catch(() => {})
    localStorage.removeItem(OWNER_KEY)
  }
}

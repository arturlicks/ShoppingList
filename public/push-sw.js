// Push notification handling, loaded into the generated service worker with
// importScripts (see vite.config.ts). Plain script, not a module.
//
// Messages come from supabase/functions/notify (PushMessage in payload.ts):
//   { v: 1, listId, listName, entry: { actor, event, item } }
// Notifications for the same list share a tag, so a burst of changes becomes
// one notification that lists them instead of many separate ones.

const VERBS = { added: 'added', checked: 'checked', unchecked: 'unchecked' }
const MAX_ENTRIES = 50
const MAX_LINES = 4
const MAX_NAMED_ITEMS = 3

/** Human-readable text for a list of { actor, event, item }, oldest first. */
function summarize(entries) {
  // Group by who did what, newest group first.
  const groups = new Map()
  for (const e of entries) {
    const key = `${e.actor}\u0000${e.event}`
    const group = groups.get(key)
    if (group) {
      groups.delete(key) // re-insert so the group moves to the end (newest)
      group.items.push(e.item)
      groups.set(key, group)
    } else {
      groups.set(key, { actor: e.actor, event: e.event, items: [e.item] })
    }
  }
  const lines = [...groups.values()].reverse().map((g) => {
    const items = [...new Set(g.items.reverse())]
    const named = items.slice(0, MAX_NAMED_ITEMS)
    const rest = items.length - named.length
    const list =
      rest > 0
        ? `${named.join(', ')} and ${rest} more`
        : named.length > 1
          ? `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
          : named[0]
    return `${g.actor} ${VERBS[g.event] ?? g.event} ${list}`
  })
  if (lines.length > MAX_LINES) {
    const hidden = lines.length - (MAX_LINES - 1)
    return [...lines.slice(0, MAX_LINES - 1), `+ ${hidden} more changes`].join('\n')
  }
  return lines.join('\n')
}

self.pushSummarize = summarize

async function showPush(message) {
  const tag = `list:${message.listId}`
  let entries = []
  try {
    const existing = await self.registration.getNotifications({ tag })
    for (const n of existing) {
      if (Array.isArray(n.data?.entries)) entries = n.data.entries
    }
  } catch {
    // getNotifications not supported: show just this change.
  }
  entries = [...entries, message.entry].slice(-MAX_ENTRIES)

  await self.registration.showNotification(message.listName, {
    body: summarize(entries),
    tag,
    renotify: true,
    icon: 'icons/pwa-192x192.png',
    badge: 'icons/pwa-64x64.png',
    timestamp: Date.now(),
    data: { listId: message.listId, entries },
  })
}

self.addEventListener('push', (event) => {
  let message = null
  try {
    message = event.data?.json() ?? null
  } catch {
    message = null
  }
  if (!message || message.v !== 1 || !message.listId || !message.entry) {
    // Browsers expect every push to show something.
    event.waitUntil(self.registration.showNotification('Shared Lists', { body: 'A list was updated.' }))
    return
  }
  event.waitUntil(showPush(message))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const listId = event.notification.data?.listId
  const url = new URL(listId ? `list/${listId}` : '', self.registration.scope).href

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((c) => c.url.startsWith(self.registration.scope))
      if (open) {
        await open.focus()
        if (open.url !== url && 'navigate' in open) await open.navigate(url).catch(() => {})
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})

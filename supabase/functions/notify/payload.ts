// Pure helpers for the notify function (no Deno or npm imports, so vitest can test them).

export type PushEvent = 'added' | 'checked' | 'unchecked'

export interface Subscription {
  endpoint: string
  p256dh: string
  auth: string
}

/** What claim_push() returns. */
export interface ClaimedPush {
  list_id: string
  list_name: string
  item_id: string
  item_title: string
  event: PushEvent
  actor_name: string
  subscriptions: Subscription[]
}

/** The JSON the service worker (public/push-sw.js) receives. */
export interface PushMessage {
  v: 1
  listId: string
  listName: string
  entry: { actor: string; event: PushEvent; item: string }
}

const MAX_TEXT = 120

const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT - 1)}…` : s)

export function buildMessage(push: ClaimedPush): PushMessage {
  return {
    v: 1,
    listId: push.list_id,
    listName: clip(push.list_name),
    entry: { actor: clip(push.actor_name), event: push.event, item: clip(push.item_title) },
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The outbox id from the request body, or null if it isn't one. */
export function parseOutboxId(body: unknown): string | null {
  const id = (body as { id?: unknown } | null)?.id
  return typeof id === 'string' && UUID.test(id) ? id : null
}

/** True when the push service says the subscription no longer exists. */
export function isGone(error: unknown): boolean {
  const status = (error as { statusCode?: unknown } | null)?.statusCode
  return status === 404 || status === 410
}

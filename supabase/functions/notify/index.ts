// Supabase Edge Function "notify": sends the Web Push notifications queued by
// the items_notify trigger (see supabase/migrations/0002_notifications.sql).
//
// Deploy:  npx supabase functions deploy notify --no-verify-jwt --project-ref <ref>
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: or https: URL)
//
// It needs no shared secret: it only acts on ids that exist in the private
// outbox (random UUIDs), and claim_push() deletes each one as it's read, so
// calling it from outside or replaying a request sends nothing.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { buildMessage, isGone, parseOutboxId, type ClaimedPush } from './payload.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT')!,
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })

  const id = parseOutboxId(await req.json().catch(() => null))
  if (!id) return new Response('bad request', { status: 400 })

  const { data, error } = await admin.rpc('claim_push', { p_id: id })
  if (error) {
    console.error('claim_push failed:', error.message)
    return new Response('error', { status: 500 })
  }
  if (!data) return Response.json({ sent: 0 })

  const push = data as ClaimedPush
  const message = JSON.stringify(buildMessage(push))
  const results = await Promise.allSettled(
    push.subscriptions.map((s) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, message, {
        TTL: 12 * 60 * 60,
        urgency: 'normal',
      }),
    ),
  )

  const gone: string[] = []
  let sent = 0
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') sent++
    else if (isGone(r.reason)) gone.push(push.subscriptions[i].endpoint)
    else console.error('push failed:', (r.reason as { statusCode?: number })?.statusCode ?? String(r.reason))
  })
  if (gone.length) {
    const { error: dropError } = await admin.rpc('drop_push_subscriptions', { p_endpoints: gone })
    if (dropError) console.error('drop_push_subscriptions failed:', dropError.message)
  }

  // Counts only: no list or item names in the logs.
  console.log(`${push.event}: sent ${sent}/${push.subscriptions.length}, dropped ${gone.length}`)
  return Response.json({ sent, dropped: gone.length })
})

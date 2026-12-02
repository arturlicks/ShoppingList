// Push notification plumbing (0002_notifications.sql): who gets queued, what
// claim_push returns, and that the internals stay private.
import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { addUsers, as, asService, createDb } from './db'

const A = '00000000-0000-0000-0000-0000000000a1' // Alice: list owner, subscribed
const B = '00000000-0000-0000-0000-0000000000b1' // Bob: member, makes changes
const C = '00000000-0000-0000-0000-0000000000c1' // Carol: not a member

const URL = 'https://example.supabase.co/functions/v1/notify'
const ALICE_PHONE = 'https://push.example.com/alice-phone'

let db: PGlite
let listId: string

async function q<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return as(db, userId, async (tx) => (await tx.query<T>(sql, params)).rows)
}

async function requests(): Promise<{ url: string; body: { id: string } }[]> {
  return (await db.query<{ url: string; body: { id: string } }>('select url, body from net.requests order by id')).rows
}

async function outbox(): Promise<{ event: string; title: string; actor_id: string }[]> {
  return (
    await db.query<{ event: string; title: string; actor_id: string }>(
      'select event, title, actor_id from private.push_outbox order by created_at, event',
    )
  ).rows
}

async function addItem(userId: string, title: string): Promise<string> {
  const [row] = await q<{ id: string }>(userId, 'insert into items (list_id, title) values ($1, $2) returning id', [
    listId,
    title,
  ])
  return row.id
}

async function claim(id: string) {
  return asService(db, async (tx) => (await tx.query<{ p: unknown }>('select claim_push($1) as p', [id])).rows[0].p)
}

beforeAll(async () => {
  db = await createDb()
  await addUsers(db, { 'alice@example.com': [A, 'Alice'], 'bob@example.com': [B, 'Bob'], 'carol@example.com': [C] })
  ;[{ id: listId }] = await q<{ id: string }>(A, `insert into lists (name) values ('Mercado') returning id`)
  const [{ code }] = await q<{ code: string }>(A, 'select create_invite($1) as code', [listId])
  await q(B, 'select join_list_by_code($1)', [code])
  await q(A, 'select save_push_subscription($1, $2, $3)', [ALICE_PHONE, 'p256dh-key', 'auth-key'])
})

beforeEach(async () => {
  await db.exec(`
    delete from net.requests;
    delete from private.push_outbox;
    delete from public.notification_prefs;
    update public.list_members set notify = true;
  `)
  await db.query(`update private.config set value = $1 where key = 'notify_url'`, [URL])
})

describe('queueing', () => {
  it('queues added, checked and unchecked by another member, and posts each id to the function', async () => {
    const id = await addItem(B, 'Leite')
    await q(B, 'update items set checked = true where id = $1', [id])
    await q(B, 'update items set checked = false where id = $1', [id])

    expect((await outbox()).map((r) => [r.event, r.title, r.actor_id])).toEqual([
      ['added', 'Leite', B],
      ['checked', 'Leite', B],
      ['unchecked', 'Leite', B],
    ])
    const posted = await requests()
    expect(posted).toHaveLength(3)
    expect(posted.every((r) => r.url === URL && typeof r.body.id === 'string')).toBe(true)
  })

  it('ignores edits that are not a check change', async () => {
    const id = await addItem(B, 'Pão')
    await db.exec('delete from net.requests; delete from private.push_outbox;')
    await q(B, `update items set title = 'Pão integral', note = 'grande' where id = $1`, [id])
    await q(B, 'update items set checked = false where id = $1', [id]) // already unchecked
    expect(await outbox()).toEqual([])
    expect(await requests()).toEqual([])
  })

  it('never notifies people about their own changes', async () => {
    await addItem(A, 'Café') // Alice is the only subscriber
    expect(await requests()).toEqual([])
  })

  it('respects a muted list', async () => {
    await q(A, 'update list_members set notify = false where list_id = $1 and user_id = $2', [listId, A])
    await addItem(B, 'Arroz')
    expect(await requests()).toEqual([])
  })

  it('respects per-event preferences', async () => {
    await q(A, 'insert into notification_prefs (user_id, on_added, on_checked, on_unchecked) values ($1, false, true, false)', [
      A,
    ])
    const id = await addItem(B, 'Feijão')
    await q(B, 'update items set checked = true where id = $1', [id])
    await q(B, 'update items set checked = false where id = $1', [id])
    expect((await outbox()).map((r) => r.event)).toEqual(['checked'])
  })

  it('sends nothing to members without a subscription, or before notify_url is set', async () => {
    await q(B, 'select save_push_subscription($1, $2, $3)', ['https://push.example.com/bob', 'k', 'a'])
    await q(B, 'delete from push_subscriptions')
    await addItem(A, 'Sal') // Bob has no device on; Alice is the actor
    expect(await requests()).toEqual([])

    await db.query(`update private.config set value = null where key = 'notify_url'`)
    await addItem(B, 'Açúcar')
    expect(await outbox()).toEqual([])
    expect(await requests()).toEqual([])
  })
})

describe('claim_push', () => {
  it('returns the message and recipients once, then nothing', async () => {
    await addItem(B, 'Ovos')
    const [{ body }] = await requests()

    expect(await claim(body.id)).toEqual({
      list_id: listId,
      list_name: 'Mercado',
      item_id: expect.any(String),
      item_title: 'Ovos',
      event: 'added',
      actor_name: 'Bob',
      subscriptions: [{ endpoint: ALICE_PHONE, p256dh: 'p256dh-key', auth: 'auth-key' }],
    })
    expect(await claim(body.id)).toBeNull()
    expect(await outbox()).toEqual([])
  })

  it('returns null for unknown ids', async () => {
    expect(await claim('00000000-0000-0000-0000-000000000000')).toBeNull()
  })
})

describe('privacy', () => {
  it('keeps the queue and claim functions away from signed-in users', async () => {
    await addItem(B, 'Queijo')
    const [{ body }] = await requests()
    await expect(q(B, 'select claim_push($1)', [body.id])).rejects.toThrow(/permission denied/)
    await expect(q(B, 'select drop_push_subscriptions($1)', [[ALICE_PHONE]])).rejects.toThrow(/permission denied/)
    await expect(q(B, 'select * from private.push_outbox')).rejects.toThrow(/permission denied/)
    await expect(q(B, 'select * from private.config')).rejects.toThrow(/permission denied/)
  })

  it('shows each person only their own subscriptions and preferences', async () => {
    await q(A, 'insert into notification_prefs (user_id, on_added) values ($1, false)', [A])
    expect(await q(B, 'select * from push_subscriptions')).toEqual([])
    expect(await q(B, 'select * from notification_prefs')).toEqual([])
    expect(await q(B, 'delete from push_subscriptions returning endpoint')).toEqual([])
    await expect(q(B, 'insert into notification_prefs (user_id) values ($1)', [A])).rejects.toThrow(/row-level security/)
    expect(await q(B, 'update notification_prefs set on_added = true returning user_id')).toEqual([])
    await expect(
      q(B, 'insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ($1, $2, $3, $4)', [
        'https://push.example.com/fake',
        A,
        'k',
        'a',
      ]),
    ).rejects.toThrow(/permission denied/)
  })

  it('lets members mute only their own membership', async () => {
    expect(
      await q(B, 'update list_members set notify = false where list_id = $1 and user_id = $2 returning 1', [listId, A]),
    ).toEqual([])
    await expect(q(B, `update list_members set role = 'owner' where user_id = $1`, [B])).rejects.toThrow(
      /permission denied/,
    )
    expect(await q(C, 'update list_members set notify = false returning 1')).toEqual([])
  })

  it('moves a device to whoever saved it last', async () => {
    const shared = 'https://push.example.com/shared-tablet'
    await q(A, 'select save_push_subscription($1, $2, $3)', [shared, 'k1', 'a1'])
    await q(B, 'select save_push_subscription($1, $2, $3)', [shared, 'k2', 'a2'])
    expect(await q(A, 'select endpoint from push_subscriptions where endpoint = $1', [shared])).toEqual([])
    expect(await q(B, 'select p256dh from push_subscriptions where endpoint = $1', [shared])).toEqual([{ p256dh: 'k2' }])
    await q(B, 'delete from push_subscriptions where endpoint = $1', [shared])
  })

  it('drops subscriptions the push service reports as gone', async () => {
    const old = 'https://push.example.com/old-phone'
    await q(A, 'select save_push_subscription($1, $2, $3)', [old, 'k', 'a'])
    await asService(db, (tx) => tx.query('select drop_push_subscriptions($1)', [[old]]))
    expect(await q(A, 'select endpoint from push_subscriptions')).toEqual([{ endpoint: ALICE_PHONE }])
  })
})

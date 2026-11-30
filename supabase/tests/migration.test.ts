// Runs supabase/migrations/*.sql against an in-process Postgres (PGlite) with a
// minimal stand-in for Supabase's auth schema and roles, then checks the
// Row-Level Security rules as different users.
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const A = '00000000-0000-0000-0000-00000000000a'
const B = '00000000-0000-0000-0000-00000000000b'
const C = '00000000-0000-0000-0000-00000000000c'

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
`

let db: PGlite

/** Run `fn` as a signed-in user (role authenticated + JWT sub), like PostgREST does. */
async function as<T>(userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated')
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId])
    return fn(tx)
  })
}

async function rows<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  return as(userId, async (tx) => (await tx.query<T>(sql, params)).rows)
}

async function createList(userId: string, name: string): Promise<string> {
  const [row] = await rows<{ id: string }>(userId, 'insert into lists (name) values ($1) returning id', [name])
  return row.id
}

async function invite(userId: string, listId: string): Promise<string> {
  const [row] = await rows<{ code: string }>(userId, 'select create_invite($1) as code', [listId])
  return row.code
}

async function join_(userId: string, code: string): Promise<string> {
  const [row] = await rows<{ id: string }>(userId, 'select join_list_by_code($1) as id', [code])
  return row.id
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SUPABASE_STUB)
  const dir = join(import.meta.dirname, '..', 'migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(dir, file), 'utf8'))
  }
  await db.query(
    `insert into auth.users (id, email, raw_user_meta_data) values
       ($1, 'alice@example.com', '{"display_name":"Alice"}'),
       ($2, 'bob@example.com', '{}'),
       ($3, 'carol@example.com', '{}')`,
    [A, B, C],
  )
})

describe('signup', () => {
  it('creates a profile with a display name', async () => {
    const r = await db.query<{ id: string; display_name: string }>('select id, display_name from profiles order by id')
    expect(r.rows).toEqual([
      { id: A, display_name: 'Alice' },
      { id: B, display_name: 'bob' },
      { id: C, display_name: 'carol' },
    ])
  })
})

describe('anonymous access', () => {
  it('can only call ping()', async () => {
    const ping = await db.transaction(async (tx) => {
      await tx.exec('set local role anon')
      return (await tx.query<{ ping: number }>('select public.ping() as ping')).rows[0].ping
    })
    expect(ping).toBe(1)
    await expect(
      db.transaction(async (tx) => {
        await tx.exec('set local role anon')
        await tx.query('select * from public.lists')
      }),
    ).rejects.toThrow(/permission denied/)
    await expect(
      db.transaction(async (tx) => {
        await tx.exec('set local role anon')
        await tx.query(`select public.join_list_by_code('ABCDEFGH')`)
      }),
    ).rejects.toThrow(/permission denied/)
  })
})

describe('lists and membership', () => {
  it('makes the creator the owner and hides the list from others', async () => {
    const listId = await createList(A, 'Groceries')
    expect(await rows(A, 'select role from list_members where list_id = $1', [listId])).toEqual([{ role: 'owner' }])
    expect(await rows(B, 'select * from lists where id = $1', [listId])).toEqual([])
    expect(await rows(C, 'select * from items')).toEqual([])
  })

  it('cannot create a list owned by someone else', async () => {
    await expect(rows(A, 'insert into lists (name, owner_id) values ($1, $2)', ['x', B])).rejects.toThrow(
      /row-level security/,
    )
  })

  it('shares a list via invite code, and both members edit live data', async () => {
    const listId = await createList(A, 'Weekend')
    await rows(A, 'insert into items (list_id, title) values ($1, $2)', [listId, 'Milk'])

    const code = await invite(A, listId)
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/)
    expect(await invite(A, listId)).toBe(code) // reused

    // Non-members can't create invites for it.
    await expect(invite(B, listId)).rejects.toThrow(/not a member/)

    const [info] = await rows<{ list_name: string; invited_by: string; already_member: boolean }>(
      B,
      'select list_name, invited_by, already_member from get_invite_info($1)',
      [code.toLowerCase()],
    )
    expect(info).toEqual({ list_name: 'Weekend', invited_by: 'Alice', already_member: false })

    expect(await join_(B, ` ${code.toLowerCase()} `)).toBe(listId)
    expect(await join_(B, code)).toBe(listId) // idempotent

    // B sees and checks A's item; the server stamps who checked it.
    const [milk] = await rows<{ id: string }>(B, 'select id from items where list_id = $1', [listId])
    await rows(B, 'update items set checked = true where id = $1', [milk.id])
    const [checked] = await rows<{ checked: boolean; checked_by: string; checked_at: string | null }>(
      A,
      'select checked, checked_by, checked_at from items where id = $1',
      [milk.id],
    )
    expect(checked.checked).toBe(true)
    expect(checked.checked_by).toBe(B)
    expect(checked.checked_at).not.toBeNull()

    await rows(A, 'update items set checked = false where id = $1', [milk.id])
    const [unchecked] = await rows<{ checked_by: string | null }>(A, 'select checked_by from items where id = $1', [
      milk.id,
    ])
    expect(unchecked.checked_by).toBeNull()

    // Each sees the other's profile; C sees neither.
    expect((await rows(B, 'select id from profiles order by id')).length).toBe(2)
    expect(await rows(C, 'select id from profiles where id <> $1', [C])).toEqual([])

    // B can rename but not take ownership or delete.
    await rows(B, 'update lists set name = $1 where id = $2', ['Weekend shop', listId])
    await expect(rows(B, 'update lists set owner_id = $1 where id = $2', [B, listId])).rejects.toThrow(
      /permission denied/,
    )
    expect(await rows(B, 'delete from lists where id = $1 returning id', [listId])).toEqual([])

    // C can't read, add, or join without a code.
    expect(await rows(C, 'select * from items where list_id = $1', [listId])).toEqual([])
    await expect(rows(C, 'insert into items (list_id, title) values ($1, $2)', [listId, 'Hack'])).rejects.toThrow(
      /row-level security/,
    )
    await expect(rows(C, 'insert into list_members (list_id, user_id) values ($1, $2)', [listId, C])).rejects.toThrow(
      /permission denied/,
    )
    expect(await rows(C, 'select * from get_invite_info($1)', ['NOPE1234'])).toEqual([])
    await expect(join_(C, 'NOPE1234')).rejects.toThrow(/invalid or expired/)
  })

  it('lets members leave, owners remove others, and owners delete the list', async () => {
    const listId = await createList(A, 'Hardware')
    const code = await invite(A, listId)
    await join_(B, code)
    await join_(C, code)

    // B leaves.
    expect(await rows(B, 'delete from list_members where list_id = $1 and user_id = $2 returning user_id', [listId, B]))
      .toHaveLength(1)
    expect(await rows(B, 'select * from lists where id = $1', [listId])).toEqual([])

    // C can't remove A (owner) and the owner can't remove themselves.
    expect(await rows(C, 'delete from list_members where list_id = $1 and user_id = $2 returning 1', [listId, A]))
      .toEqual([])
    expect(await rows(A, 'delete from list_members where list_id = $1 and user_id = $2 returning 1', [listId, A]))
      .toEqual([])

    // A removes C.
    expect(await rows(A, 'delete from list_members where list_id = $1 and user_id = $2 returning 1', [listId, C]))
      .toHaveLength(1)

    // Revoked codes stop working.
    await rows(A, 'update list_invites set revoked = true where code = $1', [code])
    await expect(join_(B, code)).rejects.toThrow(/invalid or expired/)

    // Deleting the list removes its items.
    await rows(A, 'insert into items (list_id, title) values ($1, $2)', [listId, 'Nails'])
    await rows(A, 'delete from lists where id = $1', [listId])
    const r = await db.query('select * from items where list_id = $1', [listId])
    expect(r.rows).toEqual([])
  })
})

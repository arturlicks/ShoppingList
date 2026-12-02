// Shared setup for the database tests: an in-process Postgres (PGlite) with a
// minimal stand-in for Supabase's auth schema, roles and pg_net, plus every
// migration in supabase/migrations applied in order.
import { PGlite, type Transaction } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create publication supabase_realtime;

  -- pg_net stand-in: records requests instead of sending them.
  create schema net;
  create table net.requests (id bigserial primary key, url text, body jsonb);
  create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as
    $$ insert into net.requests (url, body) values (url, body) returning id $$;
`

export async function createDb(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  const dir = join(import.meta.dirname, '..', 'migrations')
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, file), 'utf8')
      // PGlite has no pg_net; the stub above provides net.http_post.
      .replace(/create extension if not exists pg_net[^;]*;/i, '')
    await db.exec(sql)
  }
  return db
}

/** Run `fn` as a signed-in user (role authenticated + JWT sub), like PostgREST does. */
export function as<T>(db: PGlite, userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated')
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId])
    return fn(tx)
  })
}

/** Run `fn` with the Edge Function's service role. */
export function asService<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role')
    return fn(tx)
  })
}

export async function addUsers(db: PGlite, users: Record<string, [id: string, displayName?: string]>) {
  for (const [email, [id, name]] of Object.entries(users)) {
    await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
      id,
      email,
      name ? { display_name: name } : {},
    ])
  }
}

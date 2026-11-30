// A second "user" in your terminal, for testing live sync without a second phone.
//
//   node scripts/sim-user.ts <email> <password> <command> [args]
//
// Commands:
//   signup <name>            create the account (then sign in normally)
//   join <code>              join a list with an invite code
//   lists                    show your lists
//   add <listId> <title>     add an item
//   check <listId> <title>   toggle the first item with that title
//   watch <listId>           print every change to the list as it happens
//
// Reads VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY from .env.
import { createClient } from '@supabase/supabase-js'

process.loadEnvFile('.env')
const [email, password, command, ...args] = process.argv.slice(2)
if (!email || !password || !command) {
  console.error('usage: node scripts/sim-user.ts <email> <password> <command> [args]')
  process.exit(1)
}

const supabase = createClient(process.env.VITE_SUPABASE_URL!, process.env.VITE_SUPABASE_ANON_KEY!, {
  auth: { persistSession: false },
})

function fail(error: unknown): never {
  console.error('error:', error instanceof Error ? error.message : JSON.stringify(error))
  process.exit(1)
}

if (command === 'signup') {
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { display_name: args[0] ?? email } } })
  if (error) fail(error)
  console.log(data.session ? 'signed up and signed in' : 'signed up; confirm the email before signing in')
  process.exit(0)
}

const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
if (signInError) fail(signInError)

switch (command) {
  case 'join': {
    const { data, error } = await supabase.rpc('join_list_by_code', { p_code: args[0] })
    if (error) fail(error)
    console.log('joined list', data)
    break
  }
  case 'lists': {
    const { data, error } = await supabase.from('lists').select('id, name')
    if (error) fail(error)
    console.table(data)
    break
  }
  case 'add': {
    const [listId, ...title] = args
    const { data, error } = await supabase.from('items').insert({ list_id: listId, title: title.join(' ') }).select().single()
    if (error) fail(error)
    console.log('added', data.id, data.title)
    break
  }
  case 'check': {
    const [listId, ...title] = args
    const { data: found, error } = await supabase
      .from('items')
      .select('id, checked')
      .eq('list_id', listId)
      .eq('title', title.join(' '))
      .limit(1)
      .maybeSingle()
    if (error) fail(error)
    if (!found) fail(`no item "${title.join(' ')}"`)
    const { error: updateError } = await supabase.from('items').update({ checked: !found.checked }).eq('id', found.id)
    if (updateError) fail(updateError)
    console.log(found.checked ? 'unchecked' : 'checked', title.join(' '))
    break
  }
  case 'watch': {
    const [listId] = args
    supabase
      .channel(`watch:${listId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: `list_id=eq.${listId}` }, (p) => {
        const row = (p.new && 'title' in p.new ? p.new : p.old) as { title?: string; checked?: boolean; id?: string }
        console.log(new Date().toISOString(), p.eventType, row.title ?? row.id, row.checked === undefined ? '' : row.checked ? '✓' : '○')
      })
      .subscribe((status) => console.log('realtime:', status))
    // Keep running until Ctrl+C.
    await new Promise(() => {})
    break
  }
  default:
    fail(`unknown command ${command}`)
}
process.exit(0)

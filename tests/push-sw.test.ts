// Tests public/push-sw.js (a classic service-worker script) by running it in a
// sandbox with a fake `self`.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'

type Entry = { actor: string; event: string; item: string }
type Listener = (event: unknown) => void

interface Shown {
  title: string
  options: { body: string; tag: string; data: { listId: string; entries: Entry[] } }
}

let summarize: (entries: Entry[]) => string
const listeners: Record<string, Listener> = {}
let shown: Shown[] = []

beforeAll(() => {
  const code = readFileSync(join(import.meta.dirname, '../public/push-sw.js'), 'utf8')
  const self: Record<string, unknown> = {
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    registration: {
      scope: 'https://example.github.io/ShoppingList/',
      getNotifications: async ({ tag }: { tag: string }) =>
        shown.filter((n) => n.options.tag === tag).map((n) => ({ data: n.options.data })),
      showNotification: async (title: string, options: Shown['options']) => {
        shown = shown.filter((n) => n.options.tag !== options.tag)
        shown.push({ title, options })
      },
    },
  }
  runInNewContext(code, { self, URL })
  summarize = self.pushSummarize as typeof summarize
})

async function push(message: unknown) {
  let done: Promise<unknown> = Promise.resolve()
  listeners.push({ data: { json: () => message }, waitUntil: (p: Promise<unknown>) => (done = p) })
  await done
}

const e = (actor: string, event: string, item: string): Entry => ({ actor, event, item })

describe('summarize', () => {
  it('describes one change', () => {
    expect(summarize([e('Bob', 'checked', 'Leite')])).toBe('Bob checked Leite')
  })

  it('joins items by the same person and action', () => {
    expect(summarize([e('Bob', 'added', 'Leite'), e('Bob', 'added', 'Pão')])).toBe('Bob added Pão and Leite')
    expect(
      summarize(['A', 'B', 'C', 'D', 'E'].map((i) => e('Bob', 'added', i))),
    ).toBe('Bob added E, D, C and 2 more')
  })

  it('puts the newest kind of change first', () => {
    expect(summarize([e('Bob', 'added', 'Leite'), e('Ana', 'checked', 'Pão'), e('Bob', 'added', 'Ovos')])).toBe(
      'Bob added Ovos and Leite\nAna checked Pão',
    )
  })

  it('caps the number of lines', () => {
    const entries = ['A', 'B', 'C', 'D', 'E', 'F'].map((who) => e(who, 'checked', 'x'))
    expect(summarize(entries).split('\n')).toEqual(['F checked x', 'E checked x', 'D checked x', '+ 3 more changes'])
  })
})

describe('push event', () => {
  it('groups changes to the same list into one notification', async () => {
    shown = []
    const msg = (item: string, listId = 'L1') => ({
      v: 1,
      listId,
      listName: listId === 'L1' ? 'Mercado' : 'Farmácia',
      entry: e('Bob', 'added', item),
    })
    await push(msg('Leite'))
    await push(msg('Pão'))
    await push(msg('Dipirona', 'L2'))

    expect(shown.map((n) => [n.title, n.options.body])).toEqual([
      ['Mercado', 'Bob added Pão and Leite'],
      ['Farmácia', 'Bob added Dipirona'],
    ])
    expect(shown[0].options.data.listId).toBe('L1')
  })

  it('still shows something for an unexpected payload', async () => {
    shown = []
    await push({ hello: 'world' })
    expect(shown).toHaveLength(1)
  })
})

import { describe, expect, it } from 'vitest'
import { buildMessage, isGone, parseOutboxId, type ClaimedPush } from './payload'

const push: ClaimedPush = {
  list_id: 'list-1',
  list_name: 'Mercado',
  item_id: 'item-1',
  item_title: 'Leite',
  event: 'checked',
  actor_name: 'Bob',
  subscriptions: [{ endpoint: 'https://push.example.com/x', p256dh: 'k', auth: 'a' }],
}

describe('buildMessage', () => {
  it('carries what the service worker needs and no subscription data', () => {
    expect(buildMessage(push)).toEqual({
      v: 1,
      listId: 'list-1',
      listName: 'Mercado',
      entry: { actor: 'Bob', event: 'checked', item: 'Leite' },
    })
  })

  it('shortens long titles so the payload stays small', () => {
    const msg = buildMessage({ ...push, item_title: 'x'.repeat(500) })
    expect(msg.entry.item).toHaveLength(120)
    expect(msg.entry.item.endsWith('…')).toBe(true)
  })
})

describe('parseOutboxId', () => {
  it('accepts a uuid and rejects anything else', () => {
    expect(parseOutboxId({ id: '6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b' })).toBe('6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b')
    expect(parseOutboxId({ id: "1; drop table items" })).toBeNull()
    expect(parseOutboxId({ id: 42 })).toBeNull()
    expect(parseOutboxId(null)).toBeNull()
  })
})

describe('isGone', () => {
  it('treats 404 and 410 from the push service as an expired subscription', () => {
    expect(isGone({ statusCode: 410 })).toBe(true)
    expect(isGone({ statusCode: 404 })).toBe(true)
    expect(isGone({ statusCode: 429 })).toBe(false)
    expect(isGone(new Error('network'))).toBe(false)
  })
})

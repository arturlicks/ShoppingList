import { describe, expect, it } from 'vitest'
import { mergeItemEvent, sortItems } from './mergeItemEvent'
import type { Item } from './types'

const LIST = 'list-1'

function item(id: string, patch: Partial<Item> = {}): Item {
  return {
    id,
    list_id: LIST,
    title: id,
    note: null,
    checked: false,
    checked_by: null,
    checked_at: null,
    position: 1,
    created_by: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...patch,
  }
}

describe('mergeItemEvent', () => {
  it('inserts a new item', () => {
    const next = mergeItemEvent([item('a')], { eventType: 'INSERT', new: item('b') }, LIST)
    expect(next.map((i) => i.id)).toEqual(['a', 'b'])
  })

  it('treats an INSERT for a known id as an update (own optimistic insert echo)', () => {
    const next = mergeItemEvent([item('a', { title: 'old' })], { eventType: 'INSERT', new: item('a', { title: 'new', updated_at: '2026-01-02T00:00:00Z' }) }, LIST)
    expect(next).toHaveLength(1)
    expect(next[0].title).toBe('new')
  })

  it('applies an update (someone checked an item)', () => {
    const next = mergeItemEvent(
      [item('a'), item('b')],
      { eventType: 'UPDATE', new: item('b', { checked: true, updated_at: '2026-01-02T00:00:00Z' }) },
      LIST,
    )
    expect(next.find((i) => i.id === 'b')?.checked).toBe(true)
  })

  it('ignores stale updates', () => {
    const items = [item('a', { checked: true, updated_at: '2026-01-03T00:00:00Z' })]
    const next = mergeItemEvent(items, { eventType: 'UPDATE', new: item('a', { checked: false, updated_at: '2026-01-02T00:00:00Z' }) }, LIST)
    expect(next).toBe(items)
  })

  it('removes deleted items by id and ignores unknown ids', () => {
    const items = [item('a'), item('b')]
    expect(mergeItemEvent(items, { eventType: 'DELETE', old: { id: 'a' } }, LIST).map((i) => i.id)).toEqual(['b'])
    expect(mergeItemEvent(items, { eventType: 'DELETE', old: { id: 'zzz' } }, LIST)).toBe(items)
  })

  it('ignores rows from other lists and drops items moved away', () => {
    const items = [item('a')]
    expect(mergeItemEvent(items, { eventType: 'INSERT', new: item('x', { list_id: 'other' }) }, LIST)).toBe(items)
    expect(mergeItemEvent(items, { eventType: 'UPDATE', new: item('a', { list_id: 'other' }) }, LIST)).toEqual([])
  })
})

describe('sortItems', () => {
  it('splits open/done and orders each alphabetically by title', () => {
    const { open, done } = sortItems([
      item('1', { title: 'Pão', position: 3 }),
      item('2', { title: 'arroz', position: 1 }),
      item('3', { title: 'Água', position: 2 }),
      item('4', { title: 'Feijão', checked: true, checked_at: '2026-01-05T00:00:00Z' }),
      item('5', { title: 'banana', checked: true, checked_at: '2026-01-01T00:00:00Z' }),
    ])
    expect(open.map((i) => i.title)).toEqual(['Água', 'arroz', 'Pão'])
    expect(done.map((i) => i.title)).toEqual(['banana', 'Feijão'])
  })

  it('orders numbers naturally', () => {
    const { open } = sortItems([item('a', { title: 'Item 10' }), item('b', { title: 'Item 2' })])
    expect(open.map((i) => i.title)).toEqual(['Item 2', 'Item 10'])
  })
})

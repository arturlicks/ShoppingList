import { describe, expect, it } from 'vitest'
import { findExactItem, findSimilarItems, normalizeTitle } from './matchItems'
import type { Item } from './types'

let n = 0
function item(title: string, checked = false, touched = '2026-12-01T10:00:00Z'): Item {
  n++
  return {
    id: `i${n}`,
    list_id: 'L',
    title,
    note: null,
    checked,
    checked_by: null,
    checked_at: checked ? touched : null,
    position: n,
    created_by: null,
    created_at: touched,
    updated_at: touched,
  }
}

const titles = (items: Item[]) => items.map((i) => i.title)

describe('normalizeTitle', () => {
  it('ignores case, accents and extra spaces', () => {
    expect(normalizeTitle('  Pão   FRANCÊS ')).toBe('pao frances')
    expect(normalizeTitle('Açúcar')).toBe('acucar')
  })
})

describe('findExactItem', () => {
  it('finds the same item written differently', () => {
    const leite = item('Leite', true)
    expect(findExactItem([item('Pão'), leite], ' leite ')).toBe(leite)
  })

  it('prefers the open copy when there are duplicates', () => {
    const done = item('Ovos', true)
    const open = item('Ovos')
    expect(findExactItem([done, open], 'ovos')).toBe(open)
  })

  it('returns nothing for a new name or an empty one', () => {
    expect(findExactItem([item('Leite')], 'Leite condensado')).toBeUndefined()
    expect(findExactItem([item('Leite')], '   ')).toBeUndefined()
  })
})

describe('findSimilarItems', () => {
  const items = [
    item('Leite condensado', true, '2026-12-01T09:00:00Z'),
    item('Doce de leite', false),
    item('Leite', true, '2026-11-20T09:00:00Z'),
    item('Pão', false),
    item('Azeite', true),
  ]

  it('ranks the same name, then prefix, then word start, then anywhere', () => {
    expect(titles(findSimilarItems(items, 'leite'))).toEqual(['Leite', 'Leite condensado', 'Doce de leite'])
    // All match mid-word, so the most recently touched come first.
    expect(titles(findSimilarItems(items, 'eite'))).toEqual(['Doce de leite', 'Azeite', 'Leite condensado', 'Leite'])
  })

  it('matches without accents and includes completed items', () => {
    expect(titles(findSimilarItems(items, 'pao'))).toEqual(['Pão'])
    expect(findSimilarItems(items, 'azei')[0].checked).toBe(true)
  })

  it('waits for at least two letters and caps the list', () => {
    expect(findSimilarItems(items, 'l')).toEqual([])
    expect(findSimilarItems(items, 'e', 2)).toEqual([])
    expect(findSimilarItems(items, 'ei', 2)).toHaveLength(2)
  })
})

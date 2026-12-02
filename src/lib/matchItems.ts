import type { Item } from './types'

/** Lowercase, without accents and extra spaces: "  Pão  Francês" → "pao frances". */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** The item with the same name (ignoring case, accents and spacing), preferring an open one. */
export function findExactItem(items: Item[], title: string): Item | undefined {
  const q = normalizeTitle(title)
  if (!q) return undefined
  const same = items.filter((i) => normalizeTitle(i.title) === q)
  return same.find((i) => !i.checked) ?? same[0]
}

const MIN_QUERY = 2

/**
 * Existing items (open or completed) whose name contains what's being typed,
 * best matches first: same name, then starts with it, then a word starts with
 * it, then anywhere. Ties: most recently touched first.
 */
export function findSimilarItems(items: Item[], query: string, limit = 5): Item[] {
  const q = normalizeTitle(query)
  if (q.length < MIN_QUERY) return []

  const ranked: { item: Item; rank: number; touched: string }[] = []
  for (const item of items) {
    const t = normalizeTitle(item.title)
    let rank: number
    if (t === q) rank = 0
    else if (t.startsWith(q)) rank = 1
    else if (t.includes(` ${q}`)) rank = 2
    else if (t.includes(q)) rank = 3
    else continue
    ranked.push({ item, rank, touched: item.checked_at ?? item.updated_at ?? item.created_at })
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || b.touched.localeCompare(a.touched))
    .slice(0, limit)
    .map((r) => r.item)
}

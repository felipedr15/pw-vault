import type { SortOrder, VaultItem } from '../types.ts'
import { fieldsFor, getField, typeOf } from './entryTypes.ts'

// 'all', 'favorites', 'type:<id>' or 'tag:<name>'
export type VaultFilter = string

export function matchesFilter(item: VaultItem, filter: VaultFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'favorites') return Boolean(item.favorite)
  if (filter.startsWith('type:')) return typeOf(item).id === filter.slice(5)
  if (filter.startsWith('tag:')) return item.tags.includes(filter.slice(4))
  return false
}

// Secret fields are left out on purpose: matching on them would let anyone at an
// unlocked screen test guesses through the search box.
export function searchText(item: VaultItem): string {
  return [
    item.title, item.notes, typeOf(item).label, ...item.tags,
    ...fieldsFor(item).filter((f) => !f.secret).map((f) => getField(item, f.key)),
    ...(item.attachments ?? []).map((a) => a.name),
  ].join('\n').toLowerCase()
}

export function filterItems(items: VaultItem[], query: string, filter: VaultFilter, sort: SortOrder): VaultItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const time = (item: VaultItem) => new Date(item.updatedAt).getTime() || 0
  return items
    .filter((item) => {
      if (!matchesFilter(item, filter)) return false
      const haystack = words.length ? searchText(item) : ''
      return words.every((word) => haystack.includes(word))
    })
    .sort((a, b) => (sort === 'alpha' ? a.title.localeCompare(b.title) : time(b) - time(a)))
}

export function countBy(items: VaultItem[]) {
  const types: Record<string, number> = {}
  const tags: Record<string, number> = {}
  let favorites = 0
  for (const item of items) {
    const type = typeOf(item).id
    types[type] = (types[type] ?? 0) + 1
    for (const tag of new Set(item.tags)) tags[tag] = (tags[tag] ?? 0) + 1
    if (item.favorite) favorites += 1
  }
  return { types, tags, favorites }
}

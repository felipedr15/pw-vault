import type { VaultItem } from '../types'

// Entries are matched by ID only. Matching by title, username and website would
// silently drop separate entries that share all three. A backup entry with a
// missing ID, or one already used in the same backup, is kept under a new ID.
export function countReplaced(existing: VaultItem[], restored: VaultItem[]): number {
  const byId = new Map(existing.map((item) => [item.id, JSON.stringify(item)]))
  return restored.filter((item) => byId.has(item.id) && byId.get(item.id) !== JSON.stringify(item)).length
}

export function mergeRestoredItems(existing: VaultItem[], restored: VaultItem[]): VaultItem[] {
  const byId = new Map(existing.map((item) => [item.id, item]))
  const seen = new Set<string>()
  for (const item of restored) {
    const id = item.id && !seen.has(item.id) ? item.id : crypto.randomUUID()
    seen.add(id)
    byId.set(id, { ...item, id, tags: item.tags ?? [] })
  }
  return Array.from(byId.values())
}

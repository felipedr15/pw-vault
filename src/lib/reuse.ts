import type { VaultItem } from '../types.ts'
import { fieldsFor, getField } from './entryTypes.ts'

// Runs in memory on the unlocked vault. Nothing is stored or sent.
const passwordsOf = (item: VaultItem) =>
  new Set(fieldsFor(item).filter((f) => f.generate).map((f) => getField(item, f.key)).filter(Boolean))

// Groups of entries that share a password. One entry using it twice is not reuse.
export function reuseGroups(items: VaultItem[]): VaultItem[][] {
  const groups = new Map<string, VaultItem[]>()
  for (const item of items) {
    for (const password of passwordsOf(item)) {
      groups.set(password, [...(groups.get(password) ?? []), item])
    }
  }
  return [...groups.values()].filter((group) => group.length > 1)
}

export function entriesUsing(items: VaultItem[], password: string, exceptId?: string): VaultItem[] {
  if (!password) return []
  return items.filter((item) => item.id !== exceptId && passwordsOf(item).has(password))
}

import type { VaultItem } from '../types.ts'

// JSON with sorted keys, so two entries compare equal whatever their key order.
export function stable(value: unknown): string {
  return JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v) ?? 'undefined'
}

// Bookkeeping: a difference in these alone is not a conflict.
const SOFT = new Set(['updatedAt', 'createdAt', 'passwordUpdatedAt', 'favorite', 'id'])
const time = (item: VaultItem) => new Date(item.updatedAt).getTime() || 0

function sameContent(a: VaultItem, b: VaultItem): boolean {
  const strip = (item: VaultItem) => stable(Object.fromEntries(Object.entries(item).filter(([k]) => !SOFT.has(k))))
  return strip(a) === strip(b)
}

// Combines edits to different properties of one entry. Returns null when both
// sides changed the same property to different values.
function mergeProperties(base: VaultItem, local: VaultItem, remote: VaultItem): VaultItem | null {
  const newer = time(remote) > time(local) ? remote : local
  const flat = (item: VaultItem): Record<string, unknown> => {
    const { fields, ...rest } = item
    return { ...rest, ...Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [`fields.${k}`, v])) }
  }
  const [b, l, r, n] = [base, local, remote, newer].map(flat)
  const out: Record<string, unknown> = {}
  const fields: Record<string, string> = {}
  for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
    const [bs, ls, rs] = [stable(b[key]), stable(l[key]), stable(r[key])]
    let value
    if (ls === rs || rs === bs) value = l[key]
    else if (ls === bs) value = r[key]
    else if (SOFT.has(key)) value = n[key]
    else return null
    if (value === undefined) continue
    if (key.startsWith('fields.')) fields[key.slice(7)] = value as string
    else out[key] = value
  }
  if (local.fields || remote.fields) out.fields = fields
  return out as VaultItem
}

// Order is ignored: it carries no meaning, and two devices that differ only in
// order would otherwise keep sending each other their own.
export function sameItems(a: VaultItem[], b: VaultItem[]): boolean {
  const sorted = (items: VaultItem[]) => stable([...items].sort((x, y) => (x.id < y.id ? -1 : 1)))
  return a.length === b.length && sorted(a) === sorted(b)
}

export type MergeResult = { items: VaultItem[]; conflicts: number }

// Three-way merge. `base` is the last state both sides shared, or null when that
// is unknown. Then nothing counts as deleted, and entries that differ are both kept.
//
// The rule throughout: an entry disappears only if one side deleted it and the
// other left it alone, and an edit is never discarded.
export function mergeItems(base: VaultItem[] | null, local: VaultItem[], remote: VaultItem[], keepDeleted = false): MergeResult {
  const [b, l, r] = [base ?? [], local, remote].map((list) => new Map(list.map((i) => [i.id, i])))
  const items: VaultItem[] = []
  let conflicts = 0
  for (const id of new Set([...l.keys(), ...r.keys()])) {
    const [bi, li, ri] = [b.get(id), l.get(id), r.get(id)]
    if (li && ri) {
      if (stable(li) === stable(ri)) { items.push(li); continue }
      const newer = time(ri) > time(li) ? ri : li
      const merged = bi ? mergeProperties(bi, li, ri) : sameContent(li, ri) ? newer : null
      if (merged) { items.push(merged); continue }
      const older = newer === li ? ri : li
      conflicts += 1
      items.push(newer, { ...older, id: crypto.randomUUID(), title: `${older.title} (conflict copy)`, conflictOf: id } as VaultItem)
      continue
    }
    const only = (li ?? ri)!
    // Missing on one side: deleted there, unless this side has edited it since.
    if (keepDeleted || !bi || stable(bi) !== stable(only)) items.push(only)
  }
  return { items, conflicts }
}

// Replaces one entry in the current list, allowing for a change made to it in
// another tab since the form was opened.
export function applyEdit(items: VaultItem[], before: VaultItem, after: VaultItem): VaultItem[] {
  const at = items.findIndex((i) => i.id === before.id)
  if (at < 0) return [after, ...items]
  return items.toSpliced(at, 1, ...mergeItems([before], [after], [items[at]]).items)
}

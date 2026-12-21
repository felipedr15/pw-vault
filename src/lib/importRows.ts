import type { VaultItem } from '../types.ts'

export function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '').trim()
}

export function toText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim()
}

const PASSWORD_HEADERS = ['password', 'passcode', 'pwd']
const IDENTITY_HEADERS = ['username', 'user', 'login', 'email', 'company', 'account', 'service']

function headerRowIndex(grid: unknown[][]): number {
  return grid.slice(0, 20).findIndex((row) => {
    const cells = (row ?? []).map((cell) => normalizeHeader(toText(cell)))
    return PASSWORD_HEADERS.some((h) => cells.includes(h)) && IDENTITY_HEADERS.some((h) => cells.includes(h))
  })
}

// Turns one worksheet (rows of cells) into entries. Sheets without a password
// column and an identity column are ignored.
export function itemsFromGrid(grid: unknown[][], now = new Date().toISOString()): VaultItem[] {
  const start = headerRowIndex(grid)
  if (start < 0) return []
  const headers = (grid[start] ?? []).map((cell) => normalizeHeader(toText(cell)))
  return grid.slice(start + 1).flatMap((row) => {
    const cells = new Map(headers.map((header, i) => [header, toText(row?.[i])]))
    const first = (...names: string[]) => names.map((n) => cells.get(n)).find(Boolean) ?? ''
    const account = first('account')
    const website = first('service', 'website', 'site')
    const username = first('username', 'user', 'login', 'email')
    const password = first(...PASSWORD_HEADERS)
    if (!password) return []
    const notes = [['Notes', first('notes')], ['Account', account], ['Due', first('due')],
      ['Recurring', first('recurring')], ['Payment', first('payment')], ['Balance', first('balance')]]
      .filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join(' | ')
    return [{
      id: crypto.randomUUID(), title: first('company', 'title') || website || account || 'Imported Entry',
      username, password, website, notes, tags: [], updatedAt: now,
    }]
  })
}

// An import only ever adds. Rows already in the vault are skipped, and a row that
// differs from an existing entry in any way becomes its own entry.
export function mergeImportedItems(existing: VaultItem[], imported: VaultItem[]) {
  const key = (i: VaultItem) => JSON.stringify([i.title, i.username, i.password, i.website, i.notes])
  const known = new Set(existing.map(key))
  const added = imported.filter((item) => !known.has(key(item)) && known.add(key(item)))
  return { items: [...existing, ...added], added: added.length, skipped: imported.length - added.length }
}

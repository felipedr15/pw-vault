import assert from 'node:assert/strict'
import test from 'node:test'
import { itemsFromGrid, mergeImportedItems } from '../src/lib/importRows.ts'
import { countReplaced } from '../src/lib/restore.ts'

const NOW = '2026-01-01T00:00:00Z'
const grid = [['Report'], [], ['Company', 'User Name', 'Password', 'Service', 'Due'], ['Synthetic Co', 'u1', 'fake-1', 'example.invalid', '5th'], ['No password', 'u2', '', '', ''], ['', '', 'fake-3', '', '']]

test('finds the header row and maps columns', () => {
  const [one, two, ...rest] = itemsFromGrid(grid, NOW)
  assert.equal(rest.length, 0)
  assert.deepEqual({ ...one, id: 0 }, { id: 0, title: 'Synthetic Co', username: 'u1', password: 'fake-1', website: 'example.invalid', notes: 'Due: 5th', tags: [], updatedAt: NOW })
  assert.equal(two.title, 'Imported Entry')
  assert.deepEqual(itemsFromGrid([['a', 'b'], [1, 2]]), [])
})
test('an import never replaces an existing entry', () => {
  const existing = itemsFromGrid(grid, NOW).map((i, n) => ({ ...i, id: String(n), favorite: true }))
  const changed = itemsFromGrid([grid[2], ['Synthetic Co', 'u1', 'DIFFERENT', 'example.invalid', '5th']], NOW)
  const result = mergeImportedItems(existing, changed)
  assert.deepEqual(result.items.slice(0, 2), existing)
  assert.equal(result.items.length, 3)
  assert.equal(result.added, 1)
})
test('repeating an import, or repeated rows, add nothing twice', () => {
  const first = mergeImportedItems([], [...itemsFromGrid(grid, NOW), ...itemsFromGrid(grid, NOW)])
  assert.deepEqual([first.added, first.skipped], [2, 2])
  assert.deepEqual(mergeImportedItems(first.items, itemsFromGrid(grid, NOW)).added, 0)
})
test('counts the entries a restore would replace', () => {
  const a = { id: 'a', title: 'x' }
  assert.equal(countReplaced([a], [a, { id: 'b' }]), 0)
  assert.equal(countReplaced([a], [{ id: 'a', title: 'y' }]), 1)
})

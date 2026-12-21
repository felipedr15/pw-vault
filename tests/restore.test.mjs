import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeRestoredItems } from '../src/lib/restore.ts'

const item = (id, over = {}) => ({ id, title: 'T', username: 'u', password: id, website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z', ...over })

test('keeps separate entries that share title, username and website', () => {
  assert.deepEqual(mergeRestoredItems([], [item('a'), item('b')]), [item('a'), item('b')])
})
test('does not overwrite a different existing entry with the same title', () => {
  assert.deepEqual(mergeRestoredItems([item('a')], [item('b')]), [item('a'), item('b')])
})
test('restores over the entry with the same ID, so repeating a restore adds nothing', () => {
  const once = mergeRestoredItems([item('a', { password: 'changed' })], [item('a')])
  assert.deepEqual(once, [item('a')])
  assert.deepEqual(mergeRestoredItems(once, [item('a')]), once)
})
test('keeps entries with missing or repeated IDs, unknown fields and absent tags', () => {
  const merged = mergeRestoredItems([], [item('a'), item('a', { password: 'second' }), item(undefined, { tags: undefined, future: 1 })])
  assert.equal(merged.length, 3)
  assert.equal(new Set(merged.map((i) => i.id)).size, 3)
  assert.deepEqual(merged[2].tags, [])
  assert.equal(merged[2].future, 1)
})

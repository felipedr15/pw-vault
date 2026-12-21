import assert from 'node:assert/strict'
import test from 'node:test'
import { applyEdit, mergeItems, sameItems, stable } from '../src/lib/merge.ts'

const at = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString()
const item = (id, over = {}) => ({ id, title: id, username: 'u', password: 'p', website: '', notes: '', tags: [], updatedAt: at(0), ...over })
const [a, b] = [item('a'), item('b')]

test('one-sided adds, edits and deletions carry over', () => {
  const edited = { ...a, password: 'new', updatedAt: at(5) }
  const c = item('c')
  assert.deepEqual(mergeItems([a, b], [edited, b], [a, b, c]), { items: [edited, b, c], conflicts: 0 })
  assert.deepEqual(mergeItems([a, b], [a, b], [edited]).items, [edited])
  assert.deepEqual(mergeItems([a, b], [a], [a, b]).items, [a])
  assert.deepEqual(mergeItems([a, b], [a], [a, b], true).items, [a, b])
})
test('an edit beats a deletion', () => {
  const edited = { ...a, notes: 'x', updatedAt: at(1) }
  assert.deepEqual(mergeItems([a], [], [edited]).items, [edited])
  assert.deepEqual(mergeItems([a], [edited], []).items, [edited])
})
test('edits to different properties combine, including typed fields', () => {
  const base = { ...a, type: 'bitlocker', fields: { keyId: '1', recoveryKey: 'r' } }
  const left = { ...base, title: 'L', fields: { ...base.fields, keyId: '2' }, updatedAt: at(1) }
  const right = { ...base, favorite: true, fields: { recoveryKey: 'r', drive: 'C:' }, future: 1, updatedAt: at(2) }
  const { items, conflicts } = mergeItems([base], [left], [right])
  // keyId was changed on one side and removed on the other, so both are kept.
  assert.equal(conflicts, 1)
  const ok = mergeItems([base], [left], [{ ...right, fields: { ...base.fields, drive: 'C:' } }])
  assert.equal(items.length, 2)
  assert.deepEqual(ok, { conflicts: 0, items: [{ ...left, favorite: true, future: 1, fields: { keyId: '2', recoveryKey: 'r', drive: 'C:' }, updatedAt: at(2) }] })
})
test('two edits to one property keep both versions, the newer first', () => {
  const left = { ...a, password: 'left', updatedAt: at(9) }
  const right = { ...a, password: 'right', updatedAt: at(3) }
  const { items, conflicts } = mergeItems([a], [left], [right])
  assert.equal(conflicts, 1)
  assert.deepEqual(items[0], left)
  assert.deepEqual([items[1].password, items[1].title, items[1].conflictOf], ['right', 'a (conflict copy)', 'a'])
  assert.notEqual(items[1].id, 'a')
})
test('with no shared history nothing is deleted or overwritten', () => {
  const other = { ...a, password: 'other', updatedAt: at(1) }
  const { items, conflicts } = mergeItems(null, [a, b], [other])
  assert.equal(conflicts, 1)
  assert.deepEqual(items.map((i) => i.password).sort(), ['other', 'p', 'p'])
  assert.equal(mergeItems(null, [a], [{ ...a, favorite: true, updatedAt: at(1) }]).conflicts, 0)
})
test('comparison ignores the order of keys and entries', () => {
  assert.equal(stable({ x: 1, y: { b: 1, a: 2 } }), stable({ y: { a: 2, b: 1 }, x: 1 }))
  assert.ok(sameItems([a, b], [b, a]))
  assert.ok(!sameItems([a, b], [a, a]))
})
test('an edit made while another tab changed the entry loses neither', () => {
  const mine = { ...a, password: 'mine', updatedAt: at(2) }
  assert.deepEqual(applyEdit([a, b], a, mine), [mine, b])
  assert.equal(applyEdit([{ ...a, notes: 'theirs', updatedAt: at(1) }, b], a, mine)[0].notes, 'theirs')
  assert.equal(applyEdit([{ ...a, password: 'theirs', updatedAt: at(1) }, b], a, mine).length, 3)
  assert.deepEqual(applyEdit([b], a, mine), [mine, b])
})
test('randomized: devices converge and no edit is ever lost', () => {
  let seed = 42 // repeatable
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return Math.floor(seed / 65536) % n }
  for (let round = 0; round < 400; round += 1) {
    let clock = 0
    let server = Array.from({ length: 4 }, (_, i) => item(`s${i}`))
    const devices = [0, 1, 2].map(() => ({ items: server, base: server }))
    const live = new Set()
    const sync = (d) => {
      const { items } = mergeItems(d.base, d.items, server)
      d.items = d.base = server = items
    }
    for (let step = 0; step < 25; step += 1) {
      const d = devices[rnd(3)]
      const target = d.items[rnd(d.items.length || 1)]
      clock += 1
      const value = `v${clock}`
      const action = rnd(4)
      if (action === 0) { d.items = [...d.items, item(`n${clock}`, { password: value })]; live.add(value) }
      else if (action === 1 && target) {
        live.delete(target.password) // replaced on purpose, by someone who saw it
        d.items = d.items.map((i) => (i === target ? { ...i, password: value, updatedAt: at(clock) } : i))
        live.add(value)
      } else if (action === 2 && target) { live.delete(target.password); d.items = d.items.filter((i) => i !== target) }
      else sync(d)
    }
    for (const d of [...devices, ...devices]) sync(d)
    for (const d of devices) assert.ok(sameItems(d.items, server), `round ${round} did not converge`)
    const present = new Set(server.map((i) => i.password))
    for (const value of live) assert.ok(present.has(value), `round ${round} lost ${value}`)
    assert.equal(new Set(server.map((i) => i.id)).size, server.length)
  }
})

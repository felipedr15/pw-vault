import assert from 'node:assert/strict'
import test from 'node:test'
import { ENTRY_TYPES, applyForm, fieldsFor, getField, missingField, normalizeItem, primarySecret, setField, subtitleOf, toFormData, typeOf } from '../src/lib/entryTypes.ts'
import { countBy, filterItems, searchText } from '../src/lib/filter.ts'

const legacy = { id: 'a', title: 'Old login', username: 'u', password: 'fake', website: 'example.invalid', notes: 'n', tags: ['Work'], updatedAt: '2026-01-01T00:00:00Z' }
const NOW = '2026-12-21T00:00:00Z'
const form = (type, over = {}) => ({ ...toFormData(undefined, type), title: `Synthetic ${type}`, ...over })

test('a version 1 entry is unchanged by loading and counts as a login', () => {
  assert.deepEqual(normalizeItem(legacy), legacy)
  assert.equal(typeOf(legacy).id, 'login')
})
test('loading repairs missing or invalid values without dropping unknown ones', () => {
  const item = normalizeItem({ id: 'x', title: 'T', username: null, password: 123456, updatedAt: 'x', future: { a: 1 }, fields: { n: 5 } })
  assert.deepEqual([item.username, item.password, item.website, item.tags, item.fields.n], ['', '123456', '', [], '5'])
  assert.deepEqual(item.future, { a: 1 })
})
test('every type saves and reads back all of its fields', () => {
  for (const type of ENTRY_TYPES) {
    let f = form(type.id, { notes: 'note' })
    for (const def of type.fields) f = setField(f, def.key, `value-${def.key}`)
    assert.equal(missingField(f), null)
    const item = applyForm(undefined, f, NOW)
    for (const def of type.fields) assert.equal(getField(item, def.key), `value-${def.key}`)
    assert.equal(typeOf(item).id, type.id)
    assert.deepEqual(toFormData(item), f)
    if (type.id !== 'note') assert.ok(primarySecret(item).value)
    assert.ok(subtitleOf(item))
  }
})
test('typed entries always have the text properties older versions read', () => {
  for (const type of ENTRY_TYPES) {
    const item = applyForm(undefined, form(type.id), NOW)
    for (const key of ['title', 'username', 'password', 'website', 'notes']) assert.equal(typeof item[key], 'string')
    assert.ok(Array.isArray(item.tags))
  }
})
test('an edit in the previous release keeps the type, fields and attachments', () => {
  const item = applyForm(undefined, setField(form('bitlocker'), 'recoveryKey', 'synthetic'), NOW)
  const oldForm = { title: 'Renamed', username: 'x', password: 'y', website: '', notes: '', tags: [] }
  const edited = { ...item, ...oldForm, updatedAt: NOW } // what the previous release does
  assert.equal(getField(edited, 'recoveryKey'), 'synthetic')
  assert.equal(edited.type, 'bitlocker')
})
test('required values are checked per type', () => {
  assert.equal(missingField(form('login')), 'Password')
  assert.equal(missingField(form('login', { title: ' ', password: 'x' })), 'Title')
  assert.equal(missingField(form('login', { password: 'x' })), null)
  assert.equal(missingField(form('bitlocker')), 'Recovery password')
  assert.equal(missingField(form('note')), 'Note')
  assert.equal(missingField(form('file')), 'A file or password')
})
test('changing the type hides nothing that holds a value', () => {
  const item = { ...legacy, type: 'bitlocker', fields: { unknownKey: 'kept', secret: 's' } }
  const keys = fieldsFor(item).map((f) => f.key)
  for (const key of ['username', 'password', 'website', 'unknownKey', 'secret']) assert.ok(keys.includes(key), key)
  assert.equal(fieldsFor(item).find((f) => f.key === 'unknownKey').secret, true)
  assert.equal(fieldsFor(item).filter((f) => f.primary).length, 1)
})
test('a type from a newer version is shown and kept', () => {
  const item = { ...legacy, type: 'from-the-future', fields: { x: '1' } }
  assert.equal(typeOf(item).label, 'Other')
  assert.equal(applyForm(item, toFormData(item), NOW).type, 'from-the-future')
})
test('edits keep unknown properties, the creation date and the password date', () => {
  const item = { ...legacy, future: 1 }
  const renamed = applyForm(item, { ...toFormData(item), title: 'New' }, NOW)
  assert.equal(renamed.future, 1)
  assert.equal(renamed.passwordUpdatedAt, legacy.updatedAt)
  assert.ok(!('createdAt' in renamed))
  assert.equal(applyForm(item, { ...toFormData(item), password: 'changed' }, NOW).passwordUpdatedAt, NOW)
})

test('editing a version 1 entry records only what changed', () => {
  assert.deepEqual(applyForm(legacy, { ...toFormData(legacy), title: 'New' }, NOW), { ...legacy, title: 'New', updatedAt: NOW, passwordUpdatedAt: legacy.updatedAt })
  assert.equal(applyForm({ ...legacy, favorite: true }, { ...toFormData(legacy), favorite: false }, NOW).favorite, false)
})

const items = [
  { ...legacy, favorite: true },
  { ...legacy, id: 'b', title: 'Laptop drive', type: 'bitlocker', username: '', password: '', website: '', notes: '', tags: ['Home', 'Home'], fields: { keyId: 'ABCD1234', recoveryKey: '999999' }, updatedAt: NOW },
  { ...legacy, id: 'c', title: 'Signing', type: 'file', tags: [], attachments: [{ name: 'release.keystore' }] },
]
test('search covers visible values, tags, types and file names, and never secrets', () => {
  const ids = (q, f = 'all') => filterItems(items, q, f, 'alpha').map((i) => i.id)
  assert.deepEqual(ids('abcd1234'), ['b'])
  assert.deepEqual(ids('keystore'), ['c'])
  assert.deepEqual(ids('home bitlocker'), ['b'])
  assert.deepEqual(ids('999999'), [])
  assert.deepEqual(ids('fake'), [])
  assert.ok(!searchText(items[1]).includes('999999'))
})
test('filters and sorting', () => {
  const ids = (f, s = 'alpha') => filterItems(items, '', f, s).map((i) => i.id)
  assert.deepEqual(ids('favorites'), ['a'])
  assert.deepEqual(ids('type:login'), ['a'])
  assert.deepEqual(ids('tag:Home'), ['b'])
  assert.deepEqual(ids('nonsense'), [])
  assert.equal(ids('all', 'recent')[0], 'b')
  assert.deepEqual(countBy(items), { types: { login: 1, bitlocker: 1, file: 1 }, tags: { Work: 1, Home: 1 }, favorites: 1 })
})

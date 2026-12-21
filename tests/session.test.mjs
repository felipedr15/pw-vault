import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { decryptVault, encryptVault, iterationsOf } from '../src/lib/crypto.ts'
import { VaultSession } from '../src/lib/vaultSession.ts'
import { makeStore } from './sync-support.mjs'

const [VAULT, UPGRADE, SYNCED] = ['password_vault_blob_v1', 'password_vault_pre_v2_backup', 'password_vault_sync_state_v1']
const PW = 'synthetic-master-only'
const item = (id, over = {}) => ({ id, title: id, username: 'u', password: 'p', website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z', ...over })
const legacy = await encryptVault(PW, { items: [item('a'), item('b')], future: 'top' })
const stored = async (store, pw = PW) => decryptVault(pw, store.getItem(VAULT))
const add = (id) => (items) => [...items, item(id)]

// Mostly key derivation, so running side by side is much faster.
describe('vault session', { concurrency: true }, () => {
test('opening changes nothing; the first save keeps the original and unknown data', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const s = await VaultSession.open(store, PW)
  assert.deepEqual([...store.map], [[VAULT, legacy]])
  await s.update(add('c'))
  assert.equal(store.getItem(UPGRADE), legacy)
  assert.deepEqual(await stored(store), { schema: 2, future: 'top', items: [item('a'), item('b'), item('c')] })
  await s.update(add('d'))
  assert.equal(store.getItem(UPGRADE), legacy)
})
test('two tabs: neither overwrites the other', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const [one, two] = [await VaultSession.open(store, PW), await VaultSession.open(store, PW)]
  await Promise.all([one.update(add('from-one')), two.update(add('from-two')), one.update(add('again'))])
  const ids = (await stored(store)).items.map((i) => i.id).sort()
  assert.deepEqual(ids, ['a', 'again', 'b', 'from-one', 'from-two'])
  await one.reload()
  assert.equal(one.items.length, 5)
})
test('a vault from a newer version opens but is never saved over', async () => {
  const blob = await encryptVault(PW, { schema: 3, items: [item('a')] })
  const store = makeStore({ [VAULT]: blob })
  const s = await VaultSession.open(store, PW)
  await assert.rejects(s.update(add('x')), /newer version/)
  await assert.rejects(s.reencrypt('another-password'), /newer version/)
  assert.equal(store.getItem(VAULT), blob)
})
test('a failed write reports an error and changes nothing', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const s = await VaultSession.open(store, PW)
  store.setItem = () => { throw new Error('QuotaExceededError') }
  await assert.rejects(s.update(add('c')))
  assert.equal(s.items.length, 2)
  assert.equal(store.getItem(VAULT), legacy)
})
test('missing and repeated IDs become unique the same way on every load', async () => {
  const items = [item('x', { password: '1' }), item('x', { password: '2' }), item(undefined, { password: '3' })]
  const store = makeStore({ [VAULT]: await encryptVault(PW, { items }) })
  const [one, two] = [await VaultSession.open(store, PW), await VaultSession.open(store, PW)]
  assert.deepEqual(one.items.map((i) => i.id), ['x', 'x~2', 'entry-3'])
  assert.deepEqual(two.items, one.items)
})
test('locking finishes a save in progress, then clears and refuses more', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const s = await VaultSession.open(store, PW)
  const saving = s.update(add('late'))
  s.close()
  await saving
  assert.equal((await stored(store)).items.length, 3)
  await new Promise((r) => setTimeout(r))
  assert.deepEqual(s.items, [])
  assert.equal(s.verify(PW), false)
  await assert.rejects(s.update(add('x')), /locked/)
})
test('a new vault never replaces one, and forgets old sync history', async () => {
  await assert.rejects(VaultSession.create(makeStore({ [VAULT]: legacy }), PW), /already exists/)
  const store = makeStore({ [SYNCED]: '{}' })
  await VaultSession.create(store, PW)
  assert.equal(store.getItem(SYNCED), null)
})
test('changing the password converts the vault and its safety copies', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const s = await VaultSession.open(store, PW)
  await s.update(add('c'))
  await s.reencrypt('synthetic-second')
  assert.equal((await stored(store, 'synthetic-second')).items.length, 3)
  assert.equal((await decryptVault('synthetic-second', store.getItem(UPGRADE))).items.length, 2)
  await assert.rejects(stored(store))
  assert.ok(s.verify('synthetic-second'))
  await s.update(add('d'))
  assert.equal((await stored(store, 'synthetic-second')).items.length, 4)
})
test('a tab left open across a password change cannot save', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const [one, two] = [await VaultSession.open(store, PW), await VaultSession.open(store, PW)]
  await one.reencrypt('synthetic-second')
  const blob = store.getItem(VAULT)
  await assert.rejects(two.update(add('x')), /different master password/)
  assert.equal(store.getItem(VAULT), blob)
})
test('stronger key settings are opt-in, last, and are bounded', async () => {
  const store = makeStore({ [VAULT]: legacy })
  const s = await VaultSession.open(store, PW)
  await s.update(add('c'))
  assert.equal(JSON.parse(store.getItem(VAULT)).version, 1)
  await s.reencrypt(PW, 600_000)
  await s.update(add('d'))
  assert.equal(iterationsOf(store.getItem(VAULT)), 600_000)
  assert.equal((await VaultSession.open(store, PW)).items.length, 4)
  const blob = JSON.parse(store.getItem(VAULT))
  for (const iterations of [undefined, 1, 1e12, '600000']) {
    await assert.rejects(decryptVault(PW, JSON.stringify({ ...blob, iterations })), /Unsupported/)
  }
})
})

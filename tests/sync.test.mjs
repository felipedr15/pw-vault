import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { decryptVault, encryptVault, iterationsOf } from '../src/lib/crypto.ts'
import { VaultSession } from '../src/lib/vaultSession.ts'
import { checkServerUrl } from '../src/lib/syncApi.ts'
import { makeApi, makeServer, makeStore } from './sync-support.mjs'

const VAULT = 'password_vault_blob_v1'
const PRE_SYNC = 'password_vault_pre_sync_v1'
const PW = 'synthetic-master-only'
const item = (id, over = {}) => ({ id, title: id, username: 'u', password: 'p', website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z', ...over })
const add = (id) => (items) => [...items, item(id)]
const drop = (...ids) => (items) => items.filter((i) => !ids.includes(i.id))
const edit = (id, over) => (items) => items.map((i) => (i.id === id ? { ...i, ...over } : i))
const ids = (s) => s.items.map((i) => i.id).sort()
const synced = { status: 'synced', conflicts: 0 }

async function setup(first = ['a', 'b'], n = 2) {
  const server = makeServer()
  const token = (await server.request('POST', '/api/register', { body: { username: 'synthetic', password: 'synthetic-sync-pw' } })).data.token
  const api = makeApi(server, token)
  const blob = await encryptVault(PW, { items: first.map((id) => item(id)) })
  const devices = await Promise.all(Array.from({ length: n }, async () => {
    const store = makeStore({ [VAULT]: blob })
    const s = await VaultSession.open(store, PW)
    return { s, store, sync: (mode) => s.sync(api, 'account', mode) }
  }))
  for (const d of devices) assert.deepEqual(await d.sync(), synced)
  return { server, api, token, devices, remote: () => api.get() }
}

// Mostly key derivation, so running side by side is much faster.
describe('sync', { concurrency: true }, () => {
test('adds, edits and deletions reach the other device', async () => {
  const { devices: [one, two] } = await setup()
  await one.s.update(add('c')); await one.s.update(drop('a'))
  await one.sync()
  assert.deepEqual(await two.sync(), synced)
  assert.deepEqual(ids(two.s), ['b', 'c'])
})
test('changes on both devices combine, and a real conflict keeps both', async () => {
  const { devices: [one, two] } = await setup()
  await one.s.update(edit('a', { password: 'one', updatedAt: '2026-02-01T00:00:00Z' }))
  await two.s.update(edit('a', { password: 'two', updatedAt: '2026-02-02T00:00:00Z' }))
  await two.s.update(add('c'))
  await one.sync()
  assert.deepEqual(await two.sync(), { status: 'synced', conflicts: 1 })
  assert.deepEqual(await one.sync(), synced)
  assert.deepEqual(one.s.items.map((i) => i.password).sort(), ['one', 'p', 'p', 'two'])
  assert.equal((await decryptVault(PW, two.store.getItem(PRE_SYNC))).items.length, 3)
})
test('repeated syncs settle instead of re-uploading', async () => {
  const { devices: [one, two], remote } = await setup()
  await one.s.update((items) => [...items].reverse())
  for (const d of [one, two, one, two]) await d.sync()
  const { version } = await remote()
  for (const d of [one, two, one, two]) await d.sync()
  assert.equal((await remote()).version, version)
})
test('a save that lands mid-sync is merged, not overwritten', async () => {
  const { devices: [one, two], api } = await setup()
  await one.s.update(add('mine')); await two.s.update(add('theirs'))
  let raced = false
  const racing = { get: api.get, put: async (...args) => { if (!raced) { raced = true; await two.sync() } return api.put(...args) } }
  assert.deepEqual(await one.s.sync(racing, 'account'), synced)
  await two.sync()
  assert.deepEqual(ids(one.s), ['a', 'b', 'mine', 'theirs'])
  assert.deepEqual(ids(two.s), ids(one.s))
})
test('a vault with a different password is never uploaded over the cloud copy', async () => {
  const { api, remote } = await setup()
  const before = await remote()
  const store = makeStore({ [VAULT]: await encryptVault('another-password', { items: [item('z')] }) })
  const stranger = await VaultSession.open(store, 'another-password')
  assert.deepEqual(await stranger.sync(api, 'account'), { status: 'password-mismatch' })
  assert.deepEqual(await remote(), before)
  assert.deepEqual(ids(stranger), ['z'])
})
test('after a password change the other device is held back until it matches', async () => {
  const { devices: [one, two] } = await setup()
  await one.s.reencrypt('synthetic-second'); await one.s.update(drop('a'))
  assert.deepEqual(await one.sync(), synced)
  await two.s.update(add('offline'))
  assert.deepEqual(await two.sync(), { status: 'password-mismatch' })
  await two.s.reencrypt('synthetic-second')
  assert.deepEqual(await two.sync(), synced)
  assert.deepEqual(ids(two.s), ['b', 'offline'])
})
test('a mass deletion needs confirmation, and can be undone', async () => {
  const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
  const { devices: [one, two], remote } = await setup(all)
  await one.s.update(() => [])
  const before = await remote()
  assert.deepEqual(await one.sync(), { status: 'confirm-deletes', count: 7 })
  assert.deepEqual(await remote(), before)
  assert.deepEqual(await one.sync('undo'), synced)
  assert.deepEqual(ids(one.s), all)
  await one.s.update(() => [])
  assert.deepEqual(await one.sync('apply'), synced)
  assert.deepEqual(await two.sync(), { status: 'confirm-deletes', count: 7 })
  assert.equal(two.s.items.length, 7)
})
test('refuses to write to a server that cannot check versions', async () => {
  const { devices: [one] } = await setup()
  const old = { get: async () => ({ blob: null, version: null, conditional: false }), put: () => assert.fail('must not write') }
  assert.deepEqual(await one.s.sync(old, 'account'), { status: 'unsupported' })
})
test('a new device takes over the cloud copy; a wrong password stores nothing', async () => {
  const { api, devices: [one] } = await setup()
  const store = makeStore()
  await assert.rejects(VaultSession.fromCloud(store, 'wrong-password', api, 'account'))
  assert.equal(store.map.size, 0)
  const s = await VaultSession.fromCloud(store, PW, api, 'account')
  assert.deepEqual(s.items, one.s.items)
  assert.deepEqual(await s.sync(api, 'account'), synced)
  await assert.rejects(VaultSession.fromCloud(store, PW, api, 'account'), /already exists/)
})
test('a newer format in the cloud is left alone; failures and lock are reported', async () => {
  const { devices: [one], api, remote } = await setup()
  const { version } = await remote()
  await api.put(await encryptVault(PW, { schema: 99, items: [] }), version)
  assert.deepEqual(await one.sync(), { status: 'newer-version' })
  assert.equal(one.s.items.length, 2)
  assert.deepEqual(await one.s.sync({ get: async () => { throw new Error('offline') } }, 'account'), { status: 'error' })
  one.s.close()
  await assert.rejects(one.sync(), /locked/)
})
test('another account does not reuse sync history', async () => {
  const { devices: [one] } = await setup()
  const other = makeServer()
  const token = (await other.request('POST', '/api/register', { body: { username: 'other', password: 'synthetic-sync-pw' } })).data.token
  const api = makeApi(other, token)
  await api.put(await encryptVault(PW, { items: [item('z')] }), null)
  await one.s.sync(api, 'other')
  assert.deepEqual(ids(one.s), ['a', 'b', 'z'])
})
test('a cloud copy restored from an older one does not delete newer entries', async () => {
  const { server, devices: [one, two] } = await setup(Array.from({ length: 39 }, (_, i) => `e${i}`))
  const old = server.db.prepare('SELECT * FROM vaults').get()
  await one.s.update(add('new-1')); await one.s.update(add('new-2'))
  await one.sync(); await two.sync()
  server.db.prepare('UPDATE vaults SET encrypted_blob = ?, updated_at = ?').run(old.encrypted_blob, old.updated_at)
  assert.deepEqual(await one.sync(), synced)
  assert.deepEqual(await two.sync(), synced)
  assert.equal(one.s.items.length, 41)
  assert.deepEqual(ids(two.s), ids(one.s))
})
test('a strengthened vault is never weakened, and each device has to agree', async () => {
  const { devices: [one, two], remote } = await setup()
  const cloud = async () => iterationsOf((await remote()).blob)
  await two.s.update(add('from-two')); await two.sync()
  await one.s.strengthen()
  assert.deepEqual(await one.sync(), synced)
  assert.deepEqual([one.s.iterations, await cloud()], [600_000, 600_000])
  await two.s.update(add('offline'))
  const before = [await remote(), two.store.getItem(VAULT)]
  assert.deepEqual(await two.sync(), { status: 'stronger-cloud' })
  assert.deepEqual([await remote(), two.store.getItem(VAULT)], before)
  await two.s.strengthen()
  assert.deepEqual(await two.sync(), synced)
  await one.sync()
  assert.deepEqual(ids(one.s), ['a', 'b', 'from-two', 'offline'])
  assert.deepEqual(ids(two.s), ids(one.s))
  assert.equal(await cloud(), 600_000)
})
test('no failure while syncing loses an entry on either side', async () => {
  const breaks = {
    'offline before reading': (api) => ({ ...api, get: async () => { throw new TypeError('offline') } }),
    'offline before saving': (api) => ({ ...api, put: async () => { throw new TypeError('offline') } }),
    'saved, but the answer is lost': (api) => ({ ...api, put: async (...a) => { await api.put(...a); throw new TypeError('offline') } }),
    'always beaten by another device': (api) => ({ ...api, put: async () => null }),
    'cut-off cloud copy': (api) => ({ ...api, get: async () => { const r = await api.get(); return { ...r, blob: r.blob.slice(0, 200) } } }),
    'damaged cloud copy': (api) => ({ ...api, get: async () => { const r = await api.get(); const b = JSON.parse(r.blob); return { ...r, blob: JSON.stringify({ ...b, data: b.data.slice(4) }) } } }),
    'answer without a vault field': (api) => ({ ...api, get: async () => ({ conditional: true, version: null }) }),
    'answer that is not from this server': (api) => ({ ...api, get: async () => ({ blob: undefined, version: null, conditional: false }) }),
  }
  await Promise.all(Object.entries(breaks).map(async ([name, wrap]) => {
    const { api, remote, devices: [one, two] } = await setup()
    await two.s.update(add('theirs')); await two.s.update(drop('b')); await two.sync()
    await one.s.update(add('mine'))
    const [cloud, disk] = [await remote(), one.store.getItem(VAULT)]
    const result = await one.s.sync(wrap(api), 'account')
    assert.notEqual(result.status, 'synced', name)
    const local = (await decryptVault(PW, one.store.getItem(VAULT))).items.map((i) => i.id)
    assert.ok(local.includes('mine') && local.includes('a'), name)
    if (!/saving|answer is lost|beaten/.test(name)) assert.equal(one.store.getItem(VAULT), disk, name)
    if (!/answer is lost/.test(name)) assert.deepEqual(await remote(), cloud, name)
    assert.deepEqual(await one.sync(), synced, name)
    assert.deepEqual(await two.sync(), synced, name)
    assert.deepEqual(ids(one.s), ['a', 'mine', 'theirs'], name)
    assert.deepEqual(ids(two.s), ids(one.s), name)
  }))
})
test('a full disk during sync leaves the vault and the cloud as they were', async () => {
  const { remote, devices: [one, two] } = await setup()
  await two.s.update(add('theirs')); await two.sync()
  const [cloud, disk] = [await remote(), one.store.getItem(VAULT)]
  const { setItem } = one.store
  one.store.setItem = () => { throw new Error('QuotaExceededError') }
  assert.deepEqual(await one.sync(), { status: 'error' })
  assert.deepEqual([await remote(), one.store.getItem(VAULT)], [cloud, disk])
  one.store.setItem = setItem
  assert.deepEqual(await one.sync(), synced)
  assert.deepEqual(ids(one.s), ['a', 'b', 'theirs'])
})
test('server addresses must be https', () => {
  assert.equal(checkServerUrl('https://api.example.invalid/x/'), 'https://api.example.invalid')
  assert.equal(checkServerUrl('http://localhost:8787'), 'http://localhost:8787')
  for (const bad of ['http://api.example.invalid', 'javascript:alert(1)', 'api']) assert.throws(() => checkServerUrl(bad))
})
})

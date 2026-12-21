// Two devices against the real Worker code on local SQLite. The production API is
// never contacted: every request to it is answered here.
import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'
import { makeServer } from '../sync-support.mjs'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'

const item = (id, over = {}) => ({ id, title: `Entry ${id}`, username: 'u', password: `fake-${id}`, website: `${id}.example.invalid`, notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z', ...over })
const SYNC = 'password_vault_sync_v1'
const config = (token) => JSON.stringify({ workerUrl: 'https://api.mdlo.dev', token, username: 'synthetic' })

await suite('sync', async ({ check, openProfile, origin }) => {
  const server = makeServer()
  const bodies = []
  const mock = async (route, url) => {
    if (url.host !== 'api.mdlo.dev') return false
    const req = route.request()
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': '*, Authorization, Content-Type', 'Access-Control-Allow-Methods': '*' }
    if (req.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return true }
    if (req.postData()) bodies.push(req.postData())
    const res = await server.request(req.method(), url.pathname, { body: req.postData() ?? undefined, token: req.headers().authorization?.slice(7) })
    await route.fulfill({ status: res.status, headers: cors, json: res.data })
    return true
  }
  const token = (await server.request('POST', '/api/register', { body: { username: 'synthetic', password: 'synthetic-sync-pw' } })).data.token
  const blob = await encryptVault(PASSWORD, { items: [item('a'), item('b')] })
  const vaultOf = async (d) => (await decryptVault(PASSWORD, (await d.store())[VAULT])).items
  const synced = async (d) => {
    await go(d.page, 'Settings')
    await d.page.getByText('synthetic: Up to date').waitFor()
    await go(d.page, 'All Items')
  }
  const syncNow = async (d) => {
    await go(d.page, 'Settings')
    const done = d.page.waitForResponse((r) => r.url().endsWith('/api/vault'))
    await d.page.getByRole('button', { name: 'Sync', exact: true }).click()
    await done
    await synced(d)
  }
  const open = async (label) => {
    const d = await openProfile({ mock, seed: { [VAULT]: blob } })
    await unlock(d.page)
    if (label) await d.page.evaluate(([k, v]) => localStorage.setItem(k, v), [SYNC, config(token)])
    return d
  }

  const one = await open()
  await check('connecting through the form uploads only ciphertext', async () => {
    await go(one.page, 'Settings')
    await one.page.getByRole('button', { name: 'Enable Cloud Sync' }).click()
    await one.page.getByLabel('Username', { exact: true }).fill('synthetic')
    await one.page.getByLabel('Sync password').fill('synthetic-sync-pw')
    await one.page.getByRole('button', { name: 'Connect', exact: true }).click()
    await synced(one)
    const sent = bodies.join('\n')
    for (const s of ['fake-a', 'Entry a', PASSWORD]) assert.ok(!sent.includes(s))
    assert.ok(server.db.prepare('SELECT encrypted_blob FROM vaults').get())
  })
  const two = await open('two')
  await two.page.reload()
  await unlock(two.page)
  await synced(two)

  await check('a change on one device reaches the other', async () => {
    await one.page.getByRole('button', { name: 'Favorite Entry a' }).click()
    await one.page.getByRole('button', { name: 'Favorite Entry a', pressed: true }).waitFor()
    await synced(one)
    await syncNow(two)
    await two.page.getByRole('button', { name: 'Favorite Entry a', pressed: true }).waitFor()
  })
  await check('conflicting edits keep both versions and say so', async () => {
    const setPassword = async (d, value) => {
      await d.page.getByText('Entry b', { exact: true }).click()
      await d.page.getByRole('button', { name: 'Edit', exact: true }).click()
      await d.page.getByLabel('Password', { exact: true }).fill(value)
      await d.page.getByRole('button', { name: 'Update' }).click()
      await d.page.getByRole('dialog').waitFor({ state: 'detached' })
    }
    await setPassword(one, 'from-one')
    await synced(one)
    await setPassword(two, 'from-two')
    await two.page.getByText('1 entries were changed on two devices').waitFor()
    const passwords = (await vaultOf(two)).map((i) => i.password)
    for (const p of ['from-one', 'from-two']) assert.ok(passwords.includes(p), p)
  })
  await check('a restored copy with another password cannot replace the cloud vault', async () => {
    const before = server.db.prepare('SELECT * FROM vaults').get()
    const stranger = await openProfile({ mock, seed: { [VAULT]: await encryptVault('synthetic-other-pw', { items: [item('z')] }), [SYNC]: config(token) } })
    await unlock(stranger.page, 'synthetic-other-pw')
    await stranger.page.getByText('uses a different master password').waitFor()
    assert.deepEqual(server.db.prepare('SELECT * FROM vaults').get(), before)
    await stranger.context.close()
  })
  await check('disconnecting signs out on the server', async () => {
    const count = () => server.db.prepare('SELECT count(*) AS n FROM sessions').get().n
    const before = count()
    const done = one.page.waitForResponse((r) => r.url().endsWith('/api/logout'))
    await go(one.page, 'Settings')
    await one.page.getByRole('button', { name: 'Disconnect' }).click()
    await done
    assert.equal(count(), before - 1)
    assert.equal((await one.store())[SYNC], undefined)
  })
  await check('the sync server is the only outside address contacted', async () => {
    const seen = new Set([...one.requests, ...two.requests].map((r) => r.split(' ')[1]))
    assert.deepEqual([...seen], ['https://api.mdlo.dev'])
    assert.deepEqual([...one.errors, ...two.errors], [])
  })
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { makeServer } from './sync-support.mjs'

const blob = (n) => JSON.stringify({ salt: 's', iv: 'i', data: `synthetic-${n}`, version: 1 })
const signUp = async (server, username = 'synthetic') =>
  (await server.request('POST', '/api/register', { body: { username, password: 'synthetic-sync-pw' } })).data.token
const put = (server, token, n, expectedUpdatedAt) => server.request('PUT', '/api/vault', { token, body: { blob: blob(n), expectedUpdatedAt } })

test('saves only over the version the client has seen', async () => {
  const s = makeServer()
  const token = await signUp(s)
  assert.deepEqual((await s.request('GET', '/api/vault', { token })).data, { blob: null, updatedAt: null, conditionalWrites: true })
  const first = await put(s, token, 1, null)
  assert.equal(first.status, 200)
  assert.equal((await put(s, token, 2, null)).status, 409)
  const second = await put(s, token, 3, first.data.updatedAt)
  assert.equal(second.status, 200)
  assert.ok(second.data.updatedAt > first.data.updatedAt)
  assert.equal((await put(s, token, 4, first.data.updatedAt)).status, 409)
  assert.equal((await s.request('GET', '/api/vault', { token })).data.blob, blob(3))
})
test('of many simultaneous saves exactly one succeeds', async () => {
  const s = makeServer()
  const token = await signUp(s)
  const { data } = await put(s, token, 0, null)
  const results = await Promise.all(Array.from({ length: 20 }, (_, n) => put(s, token, n, data.updatedAt)))
  assert.equal(results.filter((r) => r.status === 200).length, 1)
})
test('an older client that names no version cannot overwrite anything', async () => {
  const s = makeServer()
  const token = await signUp(s)
  await put(s, token, 1, null)
  assert.equal((await s.request('PUT', '/api/vault', { token, body: { blob: blob(2) } })).status, 428)
  assert.equal((await s.request('GET', '/api/vault', { token })).data.blob, blob(1))
})
test('versions increase even if the clock steps back', async (t) => {
  const s = makeServer()
  const token = await signUp(s)
  const { data } = await put(s, token, 1, null)
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(data.updatedAt) - 60_000 })
  assert.ok((await put(s, token, 2, data.updatedAt)).data.updatedAt > data.updatedAt)
})
test('refuses anything that is not an encrypted vault', async () => {
  const s = makeServer()
  const token = await signUp(s)
  for (const bad of ['{"items":[]}', 'text', '{}', JSON.stringify({ salt: 's', iv: 'i', data: 'd', items: [] })]) {
    assert.equal((await s.request('PUT', '/api/vault', { token, body: { blob: bad, expectedUpdatedAt: null } })).status, 400)
  }
  assert.equal((await s.request('PUT', '/api/vault', { token, body: 'null' })).status, 400)
  const huge = JSON.stringify({ salt: 's', iv: 'i', data: 'x'.repeat(5 * 1024 * 1024) })
  assert.equal((await s.request('PUT', '/api/vault', { token, body: { blob: huge, expectedUpdatedAt: null } })).status, 413)
})
test('accounts are separate', async () => {
  const s = makeServer()
  const [a, b] = [await signUp(s, 'one'), await signUp(s, 'two')]
  const { data } = await put(s, a, 1, null)
  assert.equal((await put(s, b, 2, data.updatedAt)).status, 409)
  assert.equal((await s.request('GET', '/api/vault', { token: b })).data.blob, null)
})
test('session tokens are stored hashed, end at logout, and older ones keep working', async () => {
  const s = makeServer()
  const token = await signUp(s)
  const row = s.db.prepare('SELECT * FROM sessions').get()
  assert.ok(!row.token.includes(token) && row.token.startsWith('sha256:'))
  assert.equal((await s.request('GET', '/api/vault', { token: row.token })).status, 401, 'a stored hash is not a token')
  s.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run('older-raw-token', row.user_id, '2999-01-01')
  assert.equal((await s.request('GET', '/api/vault', { token: 'older-raw-token' })).status, 200)
  for (const t of [token, 'older-raw-token']) {
    await s.request('POST', '/api/logout', { token: t })
    assert.equal((await s.request('GET', '/api/vault', { token: t })).status, 401)
  }
})
test('sign-in, expiry, origin and caching', async () => {
  const s = makeServer()
  await signUp(s)
  const login = (username, password) => s.request('POST', '/api/login', { body: { username, password } })
  const ok = await login('synthetic', 'synthetic-sync-pw')
  assert.equal(ok.status, 200)
  assert.equal(ok.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual((await login('synthetic', 'wrong')).data, (await login('nobody', 'wrong')).data)
  assert.equal((await login('unknown', '')).status, 401)
  assert.equal((await s.request('GET', '/api/vault', { token: ok.data.token, origin: 'https://evil.invalid' })).status, 403)
  s.db.exec("UPDATE sessions SET expires_at = '2020-01-01'")
  assert.equal((await s.request('GET', '/api/vault', { token: ok.data.token })).status, 401)
})

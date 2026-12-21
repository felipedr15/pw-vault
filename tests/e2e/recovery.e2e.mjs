// End-to-end Recovery Export and restore, using synthetic data only.
// Runs against the production build in throwaway headless Chrome profiles.
//   npm run build && npm i --no-save playwright-core && node tests/e2e/recovery.e2e.mjs
// PLAYWRIGHT_CORE may point to a playwright-core entry file outside the repo.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { preview } from 'vite'
import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'

const core = process.env.PLAYWRIGHT_CORE
const { chromium } = await import(core ? pathToFileURL(core).href : 'playwright-core')

const OLD = 'synthetic-old-master-only'
const NEW = 'synthetic-new-recovery-only'
const VAULT = 'password_vault_blob_v1'
const KEY = 'password_vault_webauthn'
const base = { website: 'https://example.invalid', notes: '', tags: ['Personal'], updatedAt: '2026-01-01T00:00:00Z' }
const items = [
  { ...base, id: '1', title: 'Synthetic bank', username: 'user', password: 'fake-1', notes: 'multi\nline ñ 🔐', tags: ['Banking', 'Bills'] },
  { ...base, id: '2', title: 'Same name', username: 'dup', password: 'fake-2a' },
  { ...base, id: '3', title: 'same name', username: 'DUP', password: 'fake-2b' },
  { ...base, id: '4', title: 'Unknown field', username: 'x', password: 'fake-4', futureField: { keep: 'me' } },
]
const originalBlob = await encryptVault(OLD, { items })

const server = await preview({ preview: { port: 4179, strictPort: true, host: 'localhost' }, logLevel: 'error' })
const ORIGIN = 'http://localhost:4179'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
let failures = 0
const check = async (name, fn) => {
  try { await fn(); console.log(`PASS ${name}`) }
  catch (e) { failures++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 6).join('\n     ')}`) }
}

async function openProfile(seed = {}) {
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block' })
  const requests = []
  await context.route((url) => url.origin !== ORIGIN && url.protocol.startsWith('http'), (route) => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).origin}`)
    return route.request().url().includes('sync.invalid')
      ? route.fulfill({ json: { blob: null, updatedAt: '2026-01-01T00:00:00.000Z', conditionalWrites: true }, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' } })
      : route.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const logs = []
  page.on('console', (m) => logs.push(m.text()))
  await page.clock.install()
  await page.goto(ORIGIN)
  await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v) }, seed)
  await page.reload()
  const store = () => page.evaluate(() => ({ ...localStorage }))
  return { context, page, requests, logs, store }
}
const unlock = async (page, password) => {
  await page.getByLabel('Master password').fill(password)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await page.getByText('All Items').waitFor()
}
const openExport = async (page, a = NEW, b = a) => {
  await page.getByRole('button', { name: 'Recovery Export' }).click()
  await page.getByLabel('New recovery password').fill(a)
  await page.getByLabel('Confirm recovery password').fill(b)
}
const submit = (page) => page.getByRole('button', { name: 'Verify passkey and prepare backup' }).click()
const closeModal = (page) => page.getByRole('button', { name: 'Close', exact: true }).click()

try {
  const main = await openProfile({ [VAULT]: originalBlob })
  const { page } = main
  const cdp = await main.context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  // Holds the genuine passkey response so a lock or vault change can happen while it is pending.
  const holdPasskey = () => page.evaluate(() => {
    const real = navigator.credentials.get.bind(navigator.credentials)
    const gate = new Promise((resolve) => { window.releasePasskey = resolve })
    navigator.credentials.get = async (options) => {
      const result = await real(options)
      window.passkeyHeld = true
      await gate
      navigator.credentials.get = real
      return result
    }
  })
  const passkeyHeld = () => page.waitForFunction(() => window.passkeyHeld === true)
  const releasePasskey = () => page.evaluate(() => { window.passkeyHeld = false; window.releasePasskey() })
  const verified = (isUserVerified) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified })

  await unlock(page, OLD)
  await check('Recovery Export is hidden when no passkey is registered', async () => {
    assert.equal(await page.getByRole('button', { name: 'Recovery Export' }).count(), 0)
  })
  await page.getByRole('button', { name: 'Set up Biometric' }).click()
  await page.getByRole('button', { name: 'Recovery Export' }).waitFor()

  // Turn sync on (mock endpoint) so any accidental upload would be seen, then unlock with the passkey.
  await page.evaluate(() => localStorage.setItem('password_vault_sync_v1', JSON.stringify({ workerUrl: 'https://sync.invalid', token: 'synthetic', username: 'synthetic' })))
  await page.reload()
  const pushed = page.waitForResponse((r) => r.request().method() === 'PUT')
  await page.getByRole('button', { name: 'Unlock with Biometric' }).click()
  await page.getByText('4 entries').waitFor()
  await pushed
  await page.waitForFunction(() => localStorage.getItem('password_vault_sync_state_v1'))
  const before = await main.store()
  const syncCalls = () => main.requests.filter((r) => r.includes('sync.invalid')).length
  let syncBefore = syncCalls()
  assert.ok(syncBefore > 0, 'sync mock must be exercised')
  const unchanged = async () => {
    assert.deepEqual(await main.store(), before)
    assert.equal(syncCalls(), syncBefore)
    const creds = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
    assert.equal(creds.credentials.length, 1)
  }
  const noDownload = async () => assert.equal(await page.getByRole('link', { name: 'Download recovery backup' }).count(), 0)

  await check('mismatched passwords are rejected', async () => {
    await openExport(page, NEW, `${NEW}x`); await submit(page)
    await page.getByText('Passwords do not match.').waitFor()
    await noDownload(); await unchanged(); await closeModal(page)
  })
  await check('short password is blocked', async () => {
    await openExport(page, 'too-short'); await submit(page)
    await noDownload(); await unchanged(); await closeModal(page)
  })
  await check('reusing the current master password is rejected without revealing it', async () => {
    await openExport(page, OLD); await submit(page)
    await page.getByText('Choose a different recovery password.').waitFor()
    await noDownload(); await unchanged(); await closeModal(page)
  })
  await check('vault changing during verification aborts the export', async () => {
    await holdPasskey()
    await openExport(page); await submit(page)
    await page.getByRole('button', { name: 'Verifying…' }).waitFor(); await passkeyHeld()
    await page.evaluate((k) => localStorage.setItem(k, `${localStorage.getItem(k)} `), VAULT)
    await releasePasskey()
    await page.getByText('The vault changed during recovery').waitFor()
    await noDownload()
    await page.evaluate(([k, v]) => localStorage.setItem(k, v), [VAULT, before[VAULT]])
    await unchanged(); await closeModal(page)
  })
  await check('auto-lock during verification discards the export', async () => {
    await holdPasskey()
    await openExport(page); await submit(page)
    await page.getByRole('button', { name: 'Verifying…' }).waitFor(); await passkeyHeld()
    await page.clock.fastForward(16 * 60_000)
    await page.getByRole('heading', { name: 'Unlock vault' }).waitFor()
    await releasePasskey()
    await page.waitForTimeout(1500)
    await noDownload()
    assert.equal(await page.getByRole('heading', { name: 'Recovery Export' }).count(), 0)
    assert.deepEqual(await main.store(), before)
  })
  await page.getByRole('button', { name: 'Unlock with Biometric' }).click()
  await page.getByText('4 entries').waitFor()
  await page.waitForTimeout(500)

  let restoreData
  await check('successful export: complete backup, everything else unchanged', async () => {
    const calls = syncCalls()
    await openExport(page); await submit(page)
    await page.getByText('Verified backup of 4 entries').waitFor()
    const waiting = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download recovery backup' }).click()
    restoreData = await readFile(await (await waiting).path())
    const text = restoreData.toString('utf8')
    const backup = JSON.parse(text)
    assert.deepEqual(await decryptVault(NEW, backup.vaultBlob), { items })
    await assert.rejects(decryptVault(OLD, backup.vaultBlob))
    for (const s of [OLD, NEW, 'fake-1', 'Synthetic bank']) assert.ok(!text.includes(s))
    assert.deepEqual(await main.store(), before)
    assert.equal(syncCalls(), calls, 'no sync traffic during export')
    assert.ok(!(await page.locator('body').innerText()).includes(OLD), 'old password never shown')
    assert.ok(!main.logs.join('\n').includes(OLD) && !main.logs.join('\n').includes(NEW), 'no passwords in console')
    await page.getByRole('button', { name: 'Done' }).click()
  })
  await check('original vault still unlocks with the original passkey', async () => {
    await page.reload()
    await page.getByRole('button', { name: 'Unlock with Biometric' }).click()
    await page.getByText('4 entries').waitFor()
    assert.equal((await main.store())[KEY], before[KEY])
    assert.equal((await main.store())[VAULT], before[VAULT])
  })
  // Last, because the virtual authenticator stays blocked after a failed verification.
  await check('failed user verification cancels safely', async () => {
    await page.waitForTimeout(500)
    syncBefore = syncCalls()
    await verified(false)
    await openExport(page); await submit(page)
    await page.clock.fastForward(61_000)
    await page.getByText('Passkey verification was canceled or failed').waitFor({ timeout: 70_000 })
    await noDownload(); await unchanged()
    await closeModal(page)
  })
  await main.context.close()

  const createVault = async (p, password) => {
    await p.getByLabel('Master password').fill(password)
    await p.getByLabel('Confirm password').fill(password)
    await p.getByRole('button', { name: 'Create Vault' }).click()
    await p.getByText('0 entries').waitFor()
  }
  const restore = (p) => p.locator('input[accept=".json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: restoreData })
  assert.ok(restoreData, 'export must succeed before restore can be tested')

  await check('wrong password cannot restore, and leaves the vault empty', async () => {
    const other = await openProfile()
    await createVault(other.page, 'synthetic-wrong-password')
    const s = await other.store()
    await restore(other.page)
    await other.page.getByText('Restore failed').waitFor()
    assert.deepEqual(await other.store(), s)
    await other.context.close()
  })
  await check('restore into a fresh isolated profile keeps every entry, sync off', async () => {
    const fresh = await openProfile()
    await createVault(fresh.page, NEW)
    await restore(fresh.page)
    await fresh.page.getByText('Restored 4 entries.').waitFor()
    const s = await fresh.store()
    const got = (await decryptVault(NEW, s[VAULT])).items
    assert.equal(s.password_vault_sync_v1, undefined)
    assert.ok(!fresh.requests.some((r) => /sync|api\./.test(r)))
    assert.deepEqual([...got].sort((a, b) => a.id.localeCompare(b.id)), items)
    await fresh.page.reload()
    await unlock(fresh.page, NEW)
    await fresh.page.getByText('4 entries', { exact: true }).waitFor()
    await fresh.context.close()
  })
  console.log(`External origins contacted (blocked): ${[...new Set(main.requests)].join(', ')}`)
} finally {
  await browser.close()
  await server.close()
}
console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
process.exit(failures ? 1 : 0)

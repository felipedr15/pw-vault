import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'
import { contents } from './environment.mjs'

const SECRET = 'SYNTHETIC-RECOVERY-CODE'
const base = { username: 'u', password: 'fake-1', website: 'example.invalid', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z' }
const items = [
  { ...base, id: '1', title: 'Plain login' },
  { ...base, id: '2', title: 'Codes', type: 'mfa-codes', password: '', fields: { codes: SECRET } },
]

await suite('security', async ({ check, openProfile }) => {
  const blob = await encryptVault(PASSWORD, { items })
  const main = await openProfile({ seed: { [VAULT]: blob } })
  const { page, context } = main
  const confirm = page.getByRole('heading', { name: 'Confirm it’s you' })
  const reauth = async (password) => {
    await page.getByLabel('Confirm master password').fill(password)
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  }

  await check('entries with websites load no outside icons', async () => {
    await unlock(page)
    await page.waitForTimeout(500)
    assert.deepEqual(main.requests, [])
  })
  await check('the content security policy blocks injected scripts and outside connections', async () => {
    const result = await page.evaluate(async () => {
      const blocked = new Set()
      document.addEventListener('securitypolicyviolation', (e) => blocked.add(e.effectiveDirective))
      const inline = document.createElement('script'); inline.textContent = 'window.injected = 1'; document.body.append(inline)
      const outside = document.createElement('script'); outside.src = 'https://static.cloudflareinsights.com/beacon.min.js'; document.body.append(outside)
      await fetch('https://collector.example.invalid/').catch(() => {})
      const img = new Image(); img.src = 'https://collector.example.invalid/x.png'
      await new Promise((r) => setTimeout(r, 500))
      return { injected: window.injected, blocked: [...blocked].sort() }
    })
    assert.equal(result.injected, undefined)
    assert.deepEqual(result.blocked, ['connect-src', 'img-src', 'script-src-elem'])
    assert.deepEqual(main.requests, [])
  })
  await check('sensitive secrets need a fresh sign-in; ordinary ones do not', async () => {
    await page.clock.install()
    await page.reload()
    await unlock(page)
    await page.getByText('Codes', { exact: true }).click()
    await page.getByRole('button', { name: 'Show recovery codes' }).click()
    await page.getByText(SECRET).waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.clock.fastForward(3 * 60_000)
    await page.getByText('Codes', { exact: true }).click()
    await page.getByRole('button', { name: 'Show recovery codes' }).click()
    await confirm.waitFor()
    await reauth('wrong')
    await page.getByText('Incorrect master password.').waitFor()
    assert.ok(!(await page.locator('body').innerText()).includes(SECRET))
    await reauth(PASSWORD)
    await page.getByText(SECRET).waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.clock.fastForward(3 * 60_000)
    await page.getByText('Plain login').click()
    await page.getByRole('button', { name: 'Show password' }).click()
    await page.getByText('fake-1').waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
  })
  let backup
  await check('export asks again, can be canceled, and downloads after confirming', async () => {
    const exportButton = page.getByRole('button', { name: 'Export', exact: true })
    let downloads = 0
    await go(page, 'Settings')
    page.on('download', () => { downloads += 1 })
    await exportButton.click()
    await confirm.waitFor()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(300)
    assert.equal(downloads, 0)
    await exportButton.click()
    const waiting = page.waitForEvent('download')
    await reauth(PASSWORD)
    backup = await contents(waiting)
    assert.equal((await decryptVault(PASSWORD, JSON.parse(backup).vaultBlob)).items.length, 2)
  })
  const checkFile = async (buffer) => {
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Check a backup' }).click()
    await (await chooser).setFiles({ name: 'b.json', mimeType: 'application/json', buffer })
  }
  await check('checking a backup reports its contents and changes nothing', async () => {
    const before = await main.store()
    await checkFile(backup)
    await page.getByText('opens and holds 2 entries. It covers everything').waitFor()
    await checkFile(Buffer.from(JSON.stringify({ encrypted: true, version: 2, exportedAt: '2026-01-01', vaultBlob: await encryptVault('synthetic-old-pw', { items: [items[0]] }) })))
    await page.getByLabel('Password of this backup').fill('nope')
    await page.getByRole('button', { name: 'Check', exact: true }).click()
    await page.getByText('Wrong password, or the backup is damaged.').waitFor()
    await page.getByLabel('Password of this backup').fill('synthetic-old-pw')
    await page.getByRole('button', { name: 'Check', exact: true }).click()
    await page.getByText('1 entries are missing and 0 differ').waitFor()
    await checkFile(Buffer.from('{"items":[]}'))
    await page.getByText('Check failed').waitFor()
    assert.deepEqual(await main.store(), before)
  })
  await check('an edit in a second tab is merged, not overwritten', async () => {
    const other = await context.newPage()
    await other.goto(page.url())
    await unlock(other)
    await go(page, 'All Items')
    await page.getByText('Plain login').click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await page.getByLabel('Website').fill('from-first.example.invalid')
    await other.getByRole('button', { name: 'Favorite Plain login' }).click()
    await other.getByRole('button', { name: 'Favorite Plain login', pressed: true }).waitFor()
    await page.getByRole('button', { name: 'Update' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    const { items: now } = await decryptVault(PASSWORD, (await main.store())[VAULT])
    assert.equal(now.length, 2)
    const entry = now.find((i) => i.id === '1')
    assert.deepEqual([entry.favorite, entry.website], [true, 'from-first.example.invalid'])
    await other.close()
  })
  await check('locks on waking after the timeout, and clears the screen', async () => {
    await page.evaluate(() => {
      // A sleeping phone: the clock moves on but timers do not fire.
      const real = Date.now
      Date.now = () => real() + 60 * 60_000
      document.dispatchEvent(new Event('visibilitychange'))
      Date.now = real
    })
    await page.getByRole('heading', { name: 'Unlock vault' }).waitFor()
    assert.ok(!(await page.locator('body').innerText()).includes('Plain login'))
  })
  await check('no script errors, and no secrets in the console', async () => {
    assert.deepEqual(main.errors, [])
    for (const s of [SECRET, PASSWORD, 'fake-1']) assert.ok(!main.logs.join('\n').includes(s))
  })
})

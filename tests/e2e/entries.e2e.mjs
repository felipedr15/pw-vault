import { readFile } from 'node:fs/promises'
import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, createVault, restore, suite, unlock } from './harness.mjs'

const legacy = Array.from({ length: 39 }, (_, i) => ({ id: `id-${i}`, title: `Legacy ${String(i).padStart(2, '0')}`, username: `user${i}`, password: `fake-${i}`, website: '', notes: '', tags: i % 2 ? ['Work'] : [], updatedAt: '2026-01-01T00:00:00Z', ...(i === 3 ? { future: { keep: true } } : {}) }))
const KEY = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => String(n * 11).padStart(6, '0')).join('-')
const FILE = Buffer.from('SYNTHETIC-KEYSTORE-BYTES')

await suite('entries', async ({ check, openProfile }) => {
  const original = await encryptVault(PASSWORD, { items: legacy, futureTop: 'kept' })
  const main = await openProfile({ seed: { [VAULT]: original } })
  const { page } = main
  const vault = async () => decryptVault(PASSWORD, (await main.store())[VAULT])
  const save = async () => { await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }) }

  await check('opening a version 1 vault changes nothing in storage', async () => {
    await unlock(page)
    await page.getByText('39 entries').waitFor()
    assert.equal((await main.store())[VAULT], original)
  })
  await check('the first save keeps all entries, unknown data and the encrypted original', async () => {
    await page.getByRole('button', { name: 'Favorite Legacy 03' }).click()
    await page.getByRole('button', { name: 'Favorite Legacy 03', pressed: true }).waitFor()
    const payload = await vault()
    assert.equal(payload.items.length, 39)
    assert.equal(payload.futureTop, 'kept')
    assert.deepEqual(payload.items[3].future, { keep: true })
    assert.deepEqual(payload.items.filter((_, i) => i !== 3), legacy.filter((_, i) => i !== 3))
    assert.equal((await main.store()).password_vault_pre_v2_backup, original)
  })
  await check('adds a BitLocker key and catches a typing mistake', async () => {
    await page.getByRole('button', { name: '+ Add' }).click()
    const form = page.getByRole('dialog')
    await form.getByLabel('Type').selectOption('bitlocker')
    await form.getByLabel('Title').fill('Synthetic laptop')
    await form.getByLabel('Key ID').fill('1A2B3C4D-0000-0000-0000-000000000001')
    await form.getByLabel('Recovery password', { exact: true }).fill(KEY.replace('000011', '000012'))
    await form.getByText('Check group 1').waitFor()
    await form.getByLabel('Recovery password', { exact: true }).fill(KEY.replaceAll('-', ''))
    await form.getByText('Format is valid').waitFor()
    assert.equal(await form.getByRole('button', { name: /Generate/ }).count(), 0, 'no generator for recovery keys')
    await save()
    const item = (await vault()).items[0]
    assert.deepEqual([item.type, item.fields.recoveryKey], ['bitlocker', KEY])
  })
  await check('secrets stay hidden until asked for', async () => {
    await page.getByText('Synthetic laptop').click()
    assert.ok(!(await page.locator('body').innerText()).includes(KEY))
    await page.getByRole('button', { name: 'Show recovery password' }).click()
    await page.getByText(KEY).waitFor()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
  })
  let backup
  await check('attaches a signing key, encrypted at rest, and downloads it again', async () => {
    await page.getByRole('button', { name: '+ Add' }).click()
    const form = page.getByRole('dialog')
    await form.getByLabel('Type').selectOption('file')
    await form.getByLabel('Title').fill('Synthetic signing key')
    await form.getByLabel('Attach files').setInputFiles({ name: 'release.keystore', mimeType: '', buffer: FILE })
    await form.getByText('release.keystore').waitFor()
    await save()
    const raw = await page.evaluate(() => new Promise((resolve) => {
      const r = indexedDB.open('password_vault_files')
      r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAll(); q.onsuccess = () => { r.result.close(); resolve(q.result.map((b) => String.fromCharCode(...new Uint8Array(b)))) } }
    }))
    assert.equal(raw.length, 1)
    assert.ok(!raw[0].includes('KEYSTORE'))
    await page.getByText('Synthetic signing key').click()
    const waiting = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download release.keystore' }).click()
    assert.deepEqual(await readFile(await (await waiting).path()), FILE)
    await page.getByRole('button', { name: 'Close', exact: true }).click()
  })
  await check('search and filters', async () => {
    await page.getByPlaceholder('Search entries…').fill('keystore')
    await page.getByText('1 of 41 entries').waitFor()
    await page.getByPlaceholder('Search entries…').fill(KEY)
    await page.getByText('0 of 41 entries').waitFor()
    await page.getByPlaceholder('Search entries…').fill('')
    await page.getByRole('button', { name: /BitLocker keys/ }).click()
    await page.getByText('1 of 41 entries').waitFor()
    await page.getByRole('button', { name: /# Work/ }).click()
    await page.getByText('19 of 41 entries').waitFor()
    await page.getByRole('button', { name: /All Items/ }).click()
  })
  await check('export and restore into a new profile keeps entries and files', async () => {
    const waiting = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export', exact: true }).click()
    backup = await readFile(await (await waiting).path())
    assert.ok(!backup.includes('release.keystore'))
    const fresh = await openProfile()
    await createVault(fresh.page)
    await restore(fresh.page, backup)
    await fresh.page.getByText('Restored 41 entries. Restored 1 files.').waitFor()
    const got = (await decryptVault(PASSWORD, (await fresh.store())[VAULT])).items
    const byId = (list) => [...list].sort((a, b) => a.id.localeCompare(b.id))
    assert.deepEqual(byId(got), byId((await vault()).items))
    await fresh.page.getByText('Synthetic signing key').click()
    const file = fresh.page.waitForEvent('download')
    await fresh.page.getByRole('button', { name: 'Download release.keystore' }).click()
    assert.deepEqual(await readFile(await (await file).path()), FILE)
    await fresh.context.close()
  })
  await check('spreadsheet import adds and never replaces', async () => {
    const csv = 'Company,Username,Password\nLegacy 01,user1,DIFFERENT\nLegacy 02,user2,fake-2\n'
    await page.locator('input[accept=".xlsx,.xls,.csv"]').setInputFiles({ name: 'i.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    await page.getByText('Imported 1 entries from i.csv. Skipped 1').waitFor()
    const items = (await vault()).items
    assert.equal(items.length, 42)
    assert.equal(items.find((i) => i.id === 'id-1').password, 'fake-1')
  })
  await check('no script errors and no secrets in the console', async () => {
    assert.deepEqual(main.errors, [])
    for (const s of [KEY, PASSWORD, 'fake-']) assert.ok(!main.logs.join('\n').includes(s))
  })
})

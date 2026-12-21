import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'

const used = { id: '1', title: 'Existing entry', username: 'u', password: 'fake-reused-value', website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z' }

await suite('generator', async ({ check, openProfile }) => {
  const { page, store, errors } = await openProfile({ seed: { [VAULT]: await encryptVault(PASSWORD, { items: [used] }) } })
  await unlock(page)
  const value = () => page.getByLabel('Generated value').innerText()
  const save = async () => { await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByRole('dialog').waitFor({ state: 'detached' }) }

  await go(page, 'Generator')
  await check('length and character choices apply', async () => {
    assert.equal((await value()).length, 20)
    await page.getByLabel('Length').fill('32')
    await page.getByLabel('Symbols', { exact: true }).uncheck()
    assert.match(await value(), /^[A-Za-z0-9]{32}$/)
    for (const kind of ['A–Z', 'a–z', '0–9']) await page.getByLabel(kind, { exact: true }).uncheck()
    await page.getByText('Choose at least one kind of character.').waitFor()
    assert.ok(await page.getByRole('button', { name: 'Save as new entry' }).isDisabled())
    await page.getByLabel('0–9', { exact: true }).check()
    assert.match(await value(), /^\d{32}$/)
  })
  await check('PIN and passphrase', async () => {
    await page.getByRole('button', { name: 'PIN' }).click()
    assert.match(await value(), /^\d{6}$/)
    await page.getByRole('button', { name: 'Passphrase' }).click()
    await page.getByText('about 77 bits').waitFor()
    assert.match(await value(), /^[a-z-]+$/)
  })
  await check('a generated value is saved straight into a new entry', async () => {
    const made = await value()
    await page.getByRole('button', { name: 'Save as new entry' }).click()
    await page.getByLabel('Title').fill('Generated entry')
    await save()
    const { items } = await decryptVault(PASSWORD, (await store())[VAULT])
    assert.deepEqual([items[0].title, items[0].password], ['Generated entry', made])
  })
  await check('the form warns about reuse, then replaces the password', async () => {
    await go(page, 'All Items')
    await page.getByRole('button', { name: '+ Add' }).click()
    assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), '', 'no leftover generated value')
    await page.getByLabel('Password', { exact: true }).fill(used.password)
    await page.getByText('Already used by Existing entry').waitFor()
    await page.getByRole('button', { name: 'Generate password' }).click()
    const made = await value()
    await page.getByRole('button', { name: 'Use this value' }).click()
    assert.equal(await page.getByLabel('Password', { exact: true }).inputValue(), made)
    assert.equal(await page.getByText('Already used by').count(), 0)
    await page.getByText('Strength: Strong').waitFor()
  })
  await check('no script errors', async () => assert.deepEqual(errors, []))
})

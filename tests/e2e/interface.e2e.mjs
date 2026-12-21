import { decryptVault, encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'
import { items } from './pages.mjs'

await suite('interface', async ({ check, openProfile, origin }) => {
  const blob = await encryptVault(PASSWORD, { items })
  const seed = { [VAULT]: blob }
  const main = await openProfile({ seed })
  const { page } = main
  await unlock(page)
  await check('dashboard tiles lead to the affected entries', async () => {
    await go(page, 'Dashboard')
    await page.getByRole('button', { name: '1 Weak passwords' }).click()
    await page.getByText('1 of 6 entries').waitFor()
    await page.getByText('Synthetic shop').waitFor()
    await go(page, 'Dashboard')
    await page.getByRole('button', { name: '1 Not changed in 180 days' }).click()
    await page.getByText('Old forum').waitFor()
  })
  await check('BitLocker page finds a key by ID and flags a bad one', async () => {
    await go(page, 'BitLocker')
    await page.getByText('2 saved').waitFor()
    await page.getByText('Check group 1').waitFor()
    await page.getByLabel('Find by key ID').fill('1a2b 3c4d')
    await page.getByText('1 matching').waitFor()
    assert.ok(!(await page.locator('body').innerText()).includes('000011'))
    await page.getByRole('button', { name: 'Show recovery password of Synthetic laptop' }).click()
    assert.equal(await page.getByLabel('Recovery password').getByRole('listitem').count(), 8)
    await page.getByLabel('Find by key ID').fill('00000000')
    await page.getByText('No key with this ID').waitFor()
    await page.getByRole('button', { name: 'Add key' }).click()
    assert.equal(await page.getByLabel('Type').inputValue(), 'bitlocker')
  })
  await check('dialogs hold focus, close on Escape and give focus back', async () => {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press('Tab')
      assert.ok(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement.closest('dialog'))))
    }
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Add key')
  })
  await check('a click beside a form does not discard it', async () => {
    await page.getByRole('button', { name: 'Add key' }).click()
    await page.getByLabel('Title').fill('Half typed')
    await page.mouse.click(5, 5)
    assert.equal(await page.getByLabel('Title').inputValue(), 'Half typed')
    await page.keyboard.press('Escape')
  })
  const offered = await go(page, 'Settings').then(() => page.getByRole('button', { name: 'Strengthen encryption…' }).count())
  await check('stronger encryption is offered only in a build that allows it', () => assert.equal(Boolean(offered), process.env.E2E_STRENGTHEN === 'yes'))
  if (offered) await check('strengthening the encryption needs two confirmations, keeps every entry, and a wrong password still fails', async () => {
    await go(page, 'Settings')
    const original = (await main.store())[VAULT]
    await page.getByRole('button', { name: 'Strengthen encryption…' }).click()
    const confirm = page.getByRole('button', { name: 'Strengthen permanently' })
    assert.ok(await confirm.isDisabled())
    await page.getByLabel('I have a current backup').check()
    assert.ok(await confirm.isDisabled())
    await page.getByRole('button', { name: 'Cancel' }).click()
    assert.equal((await main.store())[VAULT], original)
    await page.getByRole('button', { name: 'Strengthen encryption…' }).click()
    assert.ok(!await page.getByLabel('I have a current backup').isChecked())
    await page.getByLabel('I have a current backup').check()
    await page.getByLabel('I understand that this cannot be undone').check()
    await confirm.click()
    await page.getByText('Strong: 600,000').waitFor()
    const stored = (await main.store())[VAULT]
    assert.deepEqual((await decryptVault(PASSWORD, stored)).items, items)
    await page.reload()
    await page.getByLabel('Master password').fill('synthetic-wrong')
    await page.getByRole('button', { name: 'Unlock', exact: true }).click()
    await page.getByText('Could not unlock vault.').waitFor()
    await unlock(page)
    await page.getByText('6 entries').waitFor()
  })
  await check('the lock time is remembered', async () => {
    await go(page, 'Settings')
    await page.getByLabel('Lock after inactivity').selectOption('5')
    await page.reload()
    await unlock(page)
    await go(page, 'Settings')
    assert.equal(await page.getByLabel('Lock after inactivity').inputValue(), '5')
  })
  await check('installs as an Android app: manifest, icons, shortcuts, offline start', async () => {
    const pwa = await openProfile({ seed, serviceWorkers: 'allow' })
    const manifest = await (await pwa.page.request.get(`${origin}/manifest.webmanifest`)).json()
    assert.deepEqual([manifest.id, manifest.start_url, manifest.scope, manifest.display], ['/', '/', '/', 'standalone'])
    for (const purpose of ['any', 'maskable']) {
      for (const size of ['192x192', '512x512']) {
        const icon = manifest.icons.find((i) => i.purpose === purpose && i.sizes === size)
        assert.equal((await pwa.page.request.get(origin + icon.src)).headers()['content-type'], 'image/png')
      }
    }
    await pwa.page.evaluate(() => navigator.serviceWorker.ready)
    await pwa.page.reload()
    await pwa.page.waitForFunction(() => navigator.serviceWorker.controller)
    await pwa.context.setOffline(true)
    await pwa.page.goto(origin + manifest.shortcuts[0].url)
    await pwa.page.getByLabel('Master password').fill(PASSWORD)
    await pwa.page.getByRole('button', { name: 'Unlock', exact: true }).click()
    await pwa.page.getByRole('heading', { name: 'Generator' }).waitFor()
    await pwa.page.getByRole('button', { name: 'Passphrase' }).click()
    await pwa.page.getByText('about 77 bits').waitFor()
    assert.deepEqual(pwa.errors, [])
    await pwa.context.close()
  })
})

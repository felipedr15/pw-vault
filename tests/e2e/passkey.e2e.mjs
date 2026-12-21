// Passkey failures, as a phone can produce them, with a virtual authenticator and synthetic data.
// Each one must say what went wrong, leave the vault alone, and leave the master password working.
import { encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'

const WEBAUTHN = 'password_vault_webauthn'
const items = [{ id: 'a', title: 'Synthetic entry', username: 'u', password: 'fake', website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z' }]

await suite('passkey', async ({ check, openProfile }) => {
  const { context, page, store, errors } = await openProfile({ seed: { [VAULT]: await encryptVault(PASSWORD, { items }) } })
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const authenticator = async (hasPrf) => (await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, hasPrf, isUserVerified: true, automaticPresenceSimulation: true },
  })).authenticatorId
  let device = await authenticator(true)
  const vault = async () => (await store())[VAULT]
  const passkeyUnlock = () => page.getByRole('button', { name: 'Unlock with Biometric' }).click()
  const locked = async () => { await page.reload(); await page.getByLabel('Master password').waitFor() }
  // Changes what the browser's passkey call returns, the way a phone or provider can.
  const browserReturns = (kind) => page.evaluate((k) => {
    const real = navigator.credentials.get.bind(navigator.credentials)
    navigator.credentials.get = async (options) => {
      if (k === 'refused') throw new DOMException('refused', 'NotAllowedError')
      const result = await real(options)
      return new Proxy(result, { get: (t, p) => (p === 'getClientExtensionResults' ? () => ({}) : typeof t[p] === 'function' ? t[p].bind(t) : t[p]) })
    }
  }, kind)

  await unlock(page)
  await go(page, 'Settings')
  await page.getByRole('button', { name: 'Set up Biometric' }).click()
  await page.getByRole('button', { name: 'Replace passkey' }).waitFor()
  const record = (await store())[WEBAUTHN]
  const original = await vault()

  await check('a working passkey unlocks', async () => { await locked(); await passkeyUnlock(); await go(page, 'All Items'); await page.getByText('1 entry', { exact: true }).waitFor() })
  for (const [name, setup, message] of [
    ['refused, canceled or not on this device', () => browserReturns('refused'), 'The passkey was canceled, timed out, or is not available on this device. Use your master password. (NotAllowedError)'],
    ['the phone or provider does not return the PRF key', () => browserReturns('no-prf'), 'did not return the key the vault needs (PRF)'],
    ['the stored passkey record no longer matches', async () => page.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k)); r.prfSalt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))); localStorage.setItem(k, JSON.stringify(r)) }, WEBAUTHN), 'This passkey no longer matches the vault'],
  ]) {
    await check(`${name}: says so, changes nothing, and the master password still works`, async () => {
      await locked(); const before = await store(); await setup()
      await passkeyUnlock(); await page.getByText(message).waitFor()
      const after = await store(); assert.equal(after[VAULT], original); assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort())
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [WEBAUTHN, record])
      await locked(); await unlock(page); await page.getByText('1 entry', { exact: true }).waitFor()
    })
  }
  await check('Recovery Export names the passkey problem and changes nothing', async () => {
    await browserReturns('no-prf'); await go(page, 'Settings'); await page.getByRole('button', { name: 'Recovery Export' }).click()
    await page.getByLabel('New recovery password').fill('synthetic-recovery-pw'); await page.getByLabel('Confirm recovery password').fill('synthetic-recovery-pw')
    await page.getByRole('button', { name: 'Verify passkey and prepare backup' }).click()
    await page.getByText('did not return the key the vault needs (PRF). Use your master password. Your vault is unchanged.').waitFor()
    assert.equal(await vault(), original); await page.getByRole('button', { name: 'Close', exact: true }).click()
  })
  await check('replacing with a passkey that cannot give the key keeps the existing one', async () => {
    await locked(); await unlock(page)
    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: device }); device = await authenticator(false)
    await go(page, 'Settings'); await page.getByRole('button', { name: 'Replace passkey' }).click()
    await page.getByText('The passkey was not replaced. The existing one is unchanged.').waitFor()
    assert.equal((await store())[WEBAUTHN], record); assert.equal(await vault(), original)
  })
  await check('after the old passkey is lost, a new one replaces it and unlocks; the vault is untouched', async () => {
    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: device }); device = await authenticator(true)
    await go(page, 'Settings'); await page.getByRole('button', { name: 'Replace passkey' }).click(); await page.getByText('Passkey replaced').waitFor()
    assert.notEqual((await store())[WEBAUTHN], record); assert.equal(await vault(), original)
    await locked(); await passkeyUnlock(); await go(page, 'All Items'); await page.getByText('1 entry', { exact: true }).waitFor()
  })
  await check('replacing a passkey needs a recent sign-in', async () => {
    await page.clock.install(); await page.clock.fastForward('03:00')
    await go(page, 'Settings'); await page.getByRole('button', { name: 'Replace passkey' }).click()
    await page.getByRole('heading', { name: 'Confirm it’s you' }).waitFor(); await page.getByRole('button', { name: 'Cancel' }).click()
  })
  await check('no script errors', () => assert.deepEqual(errors, []))
})

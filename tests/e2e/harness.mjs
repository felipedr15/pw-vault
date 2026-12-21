// Shared setup for the browser suites. Synthetic data only: each profile is a
// throwaway headless Chrome context, and every outside request is recorded and blocked.
import assert from 'node:assert/strict'
import { connect } from './environment.mjs'

export const VAULT = 'password_vault_blob_v1'
export const PASSWORD = 'synthetic-master-only'

export async function suite(name, run) {
  const { origin, browser, stop } = await connect()
  let failures = 0
  const check = async (label, fn) => {
    try { await fn(); console.log(`PASS ${name}: ${label}`) }
    catch (e) { failures += 1; console.log(`FAIL ${name}: ${label}\n     ${String(e.stack).split('\n').slice(0, 30).join('\n     ')}`) }
  }

  // `mock(route, url)` may answer an outside request by returning a truthy value.
  const openProfile = async ({ seed = {}, mock, ...options } = {}) => {
    const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', ...options })
    const requests = []
    await context.route((url) => url.origin !== origin && url.protocol.startsWith('http'), async (route) => {
      const url = new URL(route.request().url())
      requests.push(`${route.request().method()} ${url.origin}`)
      if (!(await mock?.(route, url))) await route.abort()
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const logs = []
    const errors = []
    page.on('console', (m) => logs.push(m.text()))
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.goto(origin)
    await page.evaluate((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v) }, seed)
    await page.reload()
    return { context, page, requests, logs, errors, store: () => page.evaluate(() => ({ ...localStorage })) }
  }

  try { await run({ check, openProfile, origin }) }
  catch (e) { failures += 1; console.log(`FAIL ${name}: suite stopped\n     ${e.stack}`) }
  finally { await stop() }
  console.log(failures ? `${name}: ${failures} FAILED` : `${name}: ALL PASSED`)
  process.exit(failures ? 1 : 0)
}

// The settings, or any other page in the main navigation.
export const go = (page, name) => page.getByRole('button', { name, exact: true }).click()

export const unlock = async (page, password = PASSWORD) => {
  await page.getByLabel('Master password').fill(password)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await go(page, 'All Items')
}
export const createVault = async (page, password = PASSWORD) => {
  await page.getByLabel('Master password').fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('button', { name: 'Create Vault' }).click()
  await go(page, 'All Items')
  await page.getByText('0 entries').waitFor()
}
export const restore = (page, buffer) =>
  page.locator('input[accept=".json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer })
export { assert }

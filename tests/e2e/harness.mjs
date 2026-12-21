// Shared setup for the browser suites. Synthetic data only: each profile is a
// throwaway headless Chrome context, and every outside request is recorded and blocked.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import { preview } from 'vite'

const core = process.env.PLAYWRIGHT_CORE
const { chromium } = await import(core ? pathToFileURL(core).href : 'playwright-core')

export const VAULT = 'password_vault_blob_v1'
export const PASSWORD = 'synthetic-master-only'

export async function suite(name, run) {
  // The production headers, so the content security policy is tested too.
  const rules = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.find((r) => r.source === '/(.*)').headers
  const headers = Object.fromEntries(rules.map((h) => [h.key, h.value]))
  // Port 0 lets suites run side by side.
  const server = await preview({ preview: { port: 0, host: 'localhost', headers }, logLevel: 'error' })
  const origin = `http://localhost:${server.httpServer.address().port}`
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  let failures = 0
  const check = async (label, fn) => {
    try { await fn(); console.log(`PASS ${name}: ${label}`) }
    catch (e) { failures += 1; console.log(`FAIL ${name}: ${label}\n     ${String(e.stack).split('\n').slice(0, 8).join('\n     ')}`) }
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
  finally { await browser.close(); await server.close() }
  console.log(failures ? `${name}: ${failures} FAILED` : `${name}: ALL PASSED`)
  process.exit(failures ? 1 : 0)
}

export const unlock = async (page, password = PASSWORD) => {
  await page.getByLabel('Master password').fill(password)
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await page.getByText('All Items').waitFor()
}
export const createVault = async (page, password = PASSWORD) => {
  await page.getByLabel('Master password').fill(password)
  await page.getByLabel('Confirm password').fill(password)
  await page.getByRole('button', { name: 'Create Vault' }).click()
  await page.getByText('0 entries').waitFor()
}
export const restore = (page, buffer) =>
  page.locator('input[accept=".json"]').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer })
export { assert }

// The built site, served with the production headers, and a headless Chrome.
// run.mjs starts one of each for all suites. A suite run alone starts its own.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const core = process.env.PLAYWRIGHT_CORE
const { chromium } = await import(core ? pathToFileURL(core).href : 'playwright-core')

export async function start() {
  const { preview } = await import('vite')
  const rules = JSON.parse(readFileSync('vercel.json', 'utf8')).headers.find((r) => r.source === '/(.*)').headers
  const headers = Object.fromEntries(rules.map((h) => [h.key, h.value]))
  // E2E_DIST tests a build in another folder, such as one with an optional feature on.
  const server = await preview({ build: { outDir: process.env.E2E_DIST ?? 'dist' }, preview: { port: 0, host: 'localhost', headers }, logLevel: 'error' })
  const chrome = await chromium.launchServer({ channel: 'chrome', headless: true })
  return {
    origin: `http://localhost:${server.httpServer.address().port}`,
    endpoint: chrome.wsEndpoint(),
    stop: async () => { await chrome.close(); await server.close() },
  }
}

export async function connect() {
  const own = process.env.E2E_ORIGIN ? null : await start()
  const browser = await chromium.connect(own?.endpoint ?? process.env.E2E_BROWSER)
  return {
    browser,
    origin: own?.origin ?? process.env.E2E_ORIGIN,
    stop: async () => { await browser.close(); await own?.stop() },
  }
}

// The contents of a finished download.
export async function contents(waiting) {
  const chunks = []
  for await (const chunk of await (await waiting).createReadStream()) chunks.push(chunk)
  return Buffer.concat(chunks)
}

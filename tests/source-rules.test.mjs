import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

const files = (await readdir('src', { recursive: true })).filter((f) => /\.tsx?$/.test(f))
const source = await Promise.all(files.map(async (f) => [f, await readFile(`src/${f}`, 'utf8')]))
source.push(['worker/index.js', await readFile('worker/index.js', 'utf8')])

test('no weak randomness, logging, telemetry or raw HTML', () => {
  const banned = /Math\.random\(|console\.|sendBeacon|dangerouslySetInnerHTML|innerHTML|eval\(|new Function|document\.write/
  for (const [file, text] of source) assert.doesNotMatch(text, banned, file)
})
test('only the sync client uses the network', () => {
  for (const [file, text] of source) {
    if (!/syncApi\.ts$|worker/.test(file)) assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|WebSocket|EventSource/, file)
  }
})
test('the page loads no outside script, and the policy stays strict', async () => {
  assert.doesNotMatch(await readFile('index.html', 'utf8'), /(src|href)="(https?:)?\/\//)
  const { headers } = JSON.parse(await readFile('vercel.json', 'utf8'))
  const csp = headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value
  assert.match(csp, /default-src 'none'; script-src 'self';/)
  assert.doesNotMatch(csp, /unsafe|\*/)
})
test('the Worker configuration keeps request logging off', async () => {
  for (const f of ['wrangler.toml', 'worker/wrangler.toml']) assert.match(await readFile(f, 'utf8'), /invocation_logs = false/)
})

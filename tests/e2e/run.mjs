// Runs every browser suite at the same time against the current build.
//   npm run build && npm i --no-save playwright-core && npm run test:e2e
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { start } from './environment.mjs'

const dir = new URL('.', import.meta.url)
const suites = readdirSync(dir).filter((f) => f.endsWith('.e2e.mjs'))
const shared = await start()
const env = { ...process.env, E2E_ORIGIN: shared.origin, E2E_BROWSER: shared.endpoint }
const codes = await Promise.all(suites.map((file) => new Promise((resolve) => {
  const child = spawn(process.execPath, [fileURLToPath(new URL(file, dir))], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  const started = Date.now()
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.on('close', (code) => { process.stdout.write(`${out}(${file}: ${Math.round((Date.now() - started) / 1000)} s)\n`); resolve(code) })
})))
await shared.stop()
process.exit(codes.some(Boolean) ? 1 : 0)

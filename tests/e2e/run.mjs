// Runs every browser suite at the same time against the current build.
//   npm run build && npm i --no-save playwright-core && npm run test:e2e
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'

const dir = new URL('.', import.meta.url)
const suites = readdirSync(dir).filter((f) => f.endsWith('.e2e.mjs'))
const codes = await Promise.all(suites.map((file) => new Promise((resolve) => {
  const child = spawn(process.execPath, [new URL(file, dir).pathname.replace(/^\/([A-Z]:)/i, '$1')], { stdio: ['ignore', 'pipe', 'inherit'] })
  const started = Date.now()
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.on('close', (code) => { process.stdout.write(`${out}(${file}: ${Math.round((Date.now() - started) / 1000)} s)\n`); resolve(code) })
})))
process.exit(codes.some(Boolean) ? 1 : 0)

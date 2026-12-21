// Opens every page at one or more sizes and checks that it fits and is accessible.
// AXE_PATH may point to an axe.min.js file, and SCREENSHOTS to a folder for
// pictures of every page. Without AXE_PATH only the layout is checked.
import { readFile } from 'node:fs/promises'
import { encryptVault } from '../../src/lib/crypto.ts'
import { PASSWORD, VAULT, assert, go, suite, unlock } from './harness.mjs'

const KEY = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => String(n * 11).padStart(6, '0')).join('-')
const base = { username: 'synthetic.user@example.invalid', password: 'V7#mQz!p2Lx@Rk9wTb4$', website: 'https://example.invalid', notes: '', tags: [], updatedAt: '2026-12-01T00:00:00Z' }
export const items = [
  { ...base, id: '1', title: 'Synthetic mail', favorite: true, tags: ['Personal'] },
  { ...base, id: '2', title: 'Synthetic shop', password: 'Password1!', tags: ['Shopping'] },
  { ...base, id: '3', title: 'Old forum with a very long name that needs to be cut off somewhere', updatedAt: '2025-01-01T00:00:00Z' },
  { ...base, id: '4', title: 'Synthetic laptop', type: 'bitlocker', username: '', password: '', website: '', fields: { device: 'Synthetic laptop', drive: 'C:', keyId: '1A2B3C4D-0000-0000-0000-000000000001', recoveryKey: KEY } },
  { ...base, id: '5', title: 'USB backup', type: 'bitlocker', username: '', password: '', website: '', fields: { drive: 'E:', keyId: '99887766-0000-0000-0000-000000000002', recoveryKey: KEY.replace('000011', '000012') } },
  { ...base, id: '6', title: 'Home Wi-Fi', type: 'wifi', username: '', website: '', fields: { ssid: 'Synthetic', security: 'WPA3' } },
]
const PAGES = ['Dashboard', 'All Items', 'BitLocker', 'Generator', 'Settings']
const axe = process.env.AXE_PATH && await readFile(process.env.AXE_PATH, 'utf8')

export const checkPages = (suiteName, sizes) => suite(suiteName, async ({ check, openProfile }) => {
  const seed = { [VAULT]: await encryptVault(PASSWORD, { items }) }
  const problems = []
  const audit = async (page, where) => {
    if (process.env.SCREENSHOTS) await page.screenshot({ path: `${process.env.SCREENSHOTS}/${where.replace(/\W+/g, '-').toLowerCase()}.png` })
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (wide > 0) problems.push(`${where}: scrolls sideways by ${wide}px`)
    const cut = await page.evaluate(() => [...document.querySelectorAll('.primary-nav .nav-text')].filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))
    if (cut.length) problems.push(`${where}: menu text cut off: ${cut.join(', ')}`)
    if (!axe) return
    await page.evaluate(axe)
    const { violations } = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }))
    for (const v of violations) problems.push(`${where}: ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)
  }

  for (const [name, options, theme] of sizes) {
    const profile = await openProfile({ seed: { ...seed, password_vault_theme: theme }, reducedMotion: 'reduce', ...options })
    const { page } = profile
    await check(`${name}: every page fits and is accessible`, async () => {
      problems.length = 0
      await audit(page, `${name} lock screen`)
      await unlock(page)
      for (const label of PAGES) { await go(page, label); await audit(page, `${name} ${label}`) }
      const strengthen = page.getByRole('button', { name: 'Strengthen encryption…' })
      if (await strengthen.count()) {
        await strengthen.click()
        await audit(page, `${name} strengthen`)
        await page.getByRole('button', { name: 'Cancel' }).click()
      }
      await go(page, 'All Items')
      await page.getByText('Synthetic mail').click()
      await audit(page, `${name} entry`)
      await page.getByRole('button', { name: 'Edit', exact: true }).click()
      await audit(page, `${name} edit form`)
      assert.deepEqual(profile.errors, [])
      assert.ok(!problems.length, `\n${problems.join('\n')}`)
    })
    await profile.context.close()
  }
})

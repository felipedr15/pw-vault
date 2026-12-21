import assert from 'node:assert/strict'
import test from 'node:test'
import { vaultHealth } from '../src/lib/health.ts'

const NOW = Date.parse('2026-12-21T00:00:00Z')
const item = (id, over = {}) => ({ id, title: id, username: '', password: 'V7#mQz!p2Lx@Rk9wTb4$', website: '', notes: '', tags: [], updatedAt: '2026-12-01T00:00:00Z', ...over })

test('each check flags the right entries', () => {
  const health = vaultHealth([
    item('ok'), item('weak', { password: 'Password1!' }), item('twin', {}),
    item('old', { password: 'n8&Fw^2sJd!0QeYx%5Gt', passwordUpdatedAt: '2026-01-01T00:00:00Z' }),
    item('expired', { type: 'api', password: '', fields: { expires: '2026-12-01' } }),
    item('soon', { type: 'license', password: '', fields: { expires: '2027-01-10' } }),
    item('later', { type: 'license', password: '', fields: { expires: '2028-01-10' } }),
    item('note', { type: 'note', password: '', updatedAt: '2020-01-01T00:00:00Z' }),
  ], NOW)
  assert.deepEqual(Object.fromEntries(Object.entries(health).map(([k, v]) => [k, [...v]])), {
    weak: ['weak'], reused: ['ok', 'twin'], old: ['old'], expiring: ['expired', 'soon'],
  })
})
test('an empty vault has nothing to flag', () => {
  for (const set of Object.values(vaultHealth([]))) assert.equal(set.size, 0)
})

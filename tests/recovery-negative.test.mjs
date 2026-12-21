import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecoveryBackup, decryptVault, encryptVault, unwrapMasterPassword, wrapMasterPassword } from '../src/lib/crypto.ts'

const oldPassword = 'synthetic-old-master-only'
const newPassword = 'synthetic-new-recovery-only'
const item = { id: 'a', title: 'T', username: 'u', password: 'p', website: '', notes: '', tags: [], updatedAt: '2026-01-01T00:00:00Z' }

test('preserves unknown fields, legacy items, unicode, order and exact duplicates', async () => {
  const payload = {
    schema: 'future', extra: { nested: [1, null, 'x'] },
    items: [
      { ...item, notes: 'línea 1\n第二行\t🔐 "quoted" \\ </script>', custom: { deep: true } },
      { id: 'legacy', title: 'No tags field', username: 'u', password: ' spaces kept ', website: '', notes: '', updatedAt: 'not-a-date' },
      { ...item, id: 'b' }, { ...item, id: 'b' },
    ],
  }
  const result = await createRecoveryBackup(oldPassword, newPassword, await encryptVault(oldPassword, payload))
  assert.equal(result.count, 4)
  assert.deepEqual(await decryptVault(newPassword, result.backup.vaultBlob), payload)
})

test('handles a large vault', async () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ ...item, id: String(i), notes: 'n'.repeat(200) }))
  const result = await createRecoveryBackup(oldPassword, newPassword, await encryptVault(oldPassword, { items }))
  assert.deepEqual(await decryptVault(newPassword, result.backup.vaultBlob), { items })
})

test('backup exposes no plaintext and no passwords, and uses fresh salt and IV', async () => {
  const secret = 'SYNTHETIC-PLAINTEXT-MARKER'
  const original = await encryptVault(oldPassword, { items: [{ ...item, title: secret, password: secret }] })
  const one = await createRecoveryBackup(oldPassword, newPassword, original)
  const two = await createRecoveryBackup(oldPassword, newPassword, original)
  const text = JSON.stringify(one)
  for (const value of [secret, oldPassword, newPassword]) assert.ok(!text.includes(value))
  assert.deepEqual(Object.keys(one.backup).sort(), ['encrypted', 'exportedAt', 'vaultBlob', 'version'])
  const [src, a, b] = [original, one.backup.vaultBlob, two.backup.vaultBlob].map((v) => JSON.parse(v))
  assert.equal(new Set([src.salt, a.salt, b.salt]).size, 3)
  assert.equal(new Set([src.iv, a.iv, b.iv]).size, 3)
})

test('rejects malformed vaults', async () => {
  const good = JSON.parse(await encryptVault(oldPassword, { items: [item] }))
  const bad = ['', 'not json', '{}', JSON.stringify({ ...good, salt: undefined }), JSON.stringify({ ...good, data: good.data.slice(0, 8) }), JSON.stringify({ ...good, iv: good.salt })]
  for (const blob of bad) await assert.rejects(createRecoveryBackup(oldPassword, newPassword, blob))
  await assert.rejects(createRecoveryBackup(oldPassword, newPassword, await encryptVault(oldPassword, { items: 'nope' })))
  await assert.rejects(createRecoveryBackup(oldPassword, newPassword, await encryptVault(oldPassword, {})))
})

test('a different passkey secret cannot unwrap the master password', async () => {
  const wrapped = await wrapMasterPassword(crypto.getRandomValues(new Uint8Array(32)), oldPassword)
  await assert.rejects(unwrapMasterPassword(crypto.getRandomValues(new Uint8Array(32)), wrapped))
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { createRecoveryBackup, decryptVault, encryptVault, wrapMasterPassword, unwrapMasterPassword } from '../src/lib/crypto.ts'

const oldPassword = 'synthetic-old-master-only'
const newPassword = 'synthetic-new-recovery-only'
const payload = { items: [
  { id: 'one', title: 'Synthetic account', username: 'example', password: 'fake-secret', website: 'https://example.invalid', notes: 'test', tags: ['Personal'], updatedAt: '2026-12-20T12:00:00Z' },
  { id: 'two', title: 'Another synthetic account', username: 'another', password: 'fake-two', website: '', notes: '', tags: [], updatedAt: '2026-12-20T12:00:00Z' },
] }
const original = await encryptVault(oldPassword, payload)

test('passkey simulation, recovery export, standard restore and original preservation', async () => {
  const prf = crypto.getRandomValues(new Uint8Array(32))
  const wrapped = await wrapMasterPassword(prf, oldPassword)
  const unlocked = await unwrapMasterPassword(prf, wrapped)
  const result = await createRecoveryBackup(unlocked, newPassword, original)
  const exported = JSON.parse(JSON.stringify(result.backup))
  assert.equal(exported.version, 2)
  assert.equal(exported.encrypted, true)
  assert.equal(result.count, payload.items.length)
  assert.deepEqual(await decryptVault(newPassword, exported.vaultBlob), payload)
  await assert.rejects(decryptVault(oldPassword, exported.vaultBlob))
  assert.deepEqual(await decryptVault(await unwrapMasterPassword(prf, wrapped), original), payload)
  await assert.rejects(decryptVault(newPassword, original))
})

test('rejects the same or short recovery password', async () => {
  await assert.rejects(createRecoveryBackup(oldPassword, oldPassword, original))
  await assert.rejects(createRecoveryBackup(oldPassword, 'short', original))
})

test('rejects a wrong old password', async () => {
  await assert.rejects(createRecoveryBackup('wrong-password', newPassword, original))
})

test('rejects an empty vault', async () => {
  await assert.rejects(createRecoveryBackup(oldPassword, newPassword, await encryptVault(oldPassword, { items: [] })))
})

test('rejects a corrupt source ciphertext', async () => {
  const blob = JSON.parse(original)
  blob.data = (blob.data[0] === 'A' ? 'B' : 'A') + blob.data.slice(1)
  await assert.rejects(createRecoveryBackup(oldPassword, newPassword, JSON.stringify(blob)))
})

test('rejects a tampered recovery ciphertext', async () => {
  const result = await createRecoveryBackup(oldPassword, newPassword, original)
  const blob = JSON.parse(result.backup.vaultBlob)
  blob.data = (blob.data[0] === 'A' ? 'B' : 'A') + blob.data.slice(1)
  await assert.rejects(decryptVault(newPassword, JSON.stringify(blob)))
})

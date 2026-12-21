import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_ATTACHMENT_BYTES, decryptAttachment, encryptAttachment } from '../src/lib/attachments.ts'
import { addAttachments, makeBackup, parseBackup, readAttachments } from '../src/lib/backup.ts'
import { decryptVault, encryptVault } from '../src/lib/crypto.ts'

const plain = new TextEncoder().encode('SYNTHETIC KEYSTORE CONTENT')
const file = await encryptAttachment('release.keystore', '', plain)
const other = await encryptAttachment('other.bin', '', new Uint8Array(100_000).fill(7))
const store = new Map([[file.meta.id, file.data], [other.meta.id, other.data]])
const load = async (id) => store.get(id)

test('round trip, with a new key for every file', async () => {
  assert.deepEqual(new Uint8Array(await decryptAttachment(file.meta, file.data)), plain)
  assert.notEqual(file.meta.key, other.meta.key)
  assert.ok(!Buffer.from(file.data).includes(Buffer.from('KEYSTORE')))
})
test('rejects a changed, swapped or mislabeled file', async () => {
  const bad = file.data.slice(0)
  new Uint8Array(bad)[0] ^= 1
  await assert.rejects(decryptAttachment(file.meta, bad))
  await assert.rejects(decryptAttachment(file.meta, other.data))
  await assert.rejects(decryptAttachment({ ...file.meta, id: other.meta.id }, file.data))
  await assert.rejects(decryptAttachment({ ...file.meta, sha256: other.meta.sha256 }, file.data))
})
test('rejects empty and oversized files', async () => {
  await assert.rejects(encryptAttachment('e', '', new Uint8Array()), /empty/)
  await assert.rejects(encryptAttachment('b', '', new Uint8Array(MAX_ATTACHMENT_BYTES + 1)), /larger/)
})
test('a backup carries the files, and no key or plaintext', async () => {
  const blob = await encryptVault('synthetic-password', { items: [{ id: '1', attachments: [file.meta, other.meta] }] })
  const { backup, missing } = await addAttachments(makeBackup(blob), [file.meta, other.meta], load)
  const text = JSON.stringify(backup)
  assert.deepEqual(missing, [])
  assert.equal(backup.version, 3)
  for (const s of [file.meta.key, 'release.keystore', 'KEYSTORE']) assert.ok(!text.includes(s))
  const parsed = parseBackup(text)
  const metas = (await decryptVault('synthetic-password', parsed.vaultBlob)).items[0].attachments
  const read = await readAttachments(parsed, metas)
  assert.equal(read.missing.length, 0)
  assert.deepEqual(new Uint8Array(await decryptAttachment(metas[0], read.files[0].data)), plain)
})
test('missing or damaged files are reported, not silently skipped', async () => {
  const damaged = async (id) => (id === file.meta.id ? new ArrayBuffer(40) : undefined)
  const { backup, missing } = await addAttachments(makeBackup('x'), [file.meta, other.meta], damaged)
  assert.deepEqual(missing, ['release.keystore', 'other.bin'])
  assert.equal((await readAttachments(backup, [file.meta])).missing.length, 1)
  assert.equal((await readAttachments(makeBackup('x'), [file.meta])).missing.length, 1)
})
test('a vault without files keeps the version 2 backup format', async () => {
  const { backup } = await addAttachments(makeBackup('x', '2026-01-01'), [], load)
  assert.deepEqual(backup, { encrypted: true, vaultBlob: 'x', exportedAt: '2026-01-01', version: 2 })
  for (const bad of ['null', '{}', '{"encrypted":true}', '[]', 'x']) assert.throws(() => parseBackup(bad))
})

import type { AttachmentMeta, PreparedAttachment, VaultItem } from '../types.ts'
import { base64ToBytes, bytesToBase64 } from './crypto.ts'

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

async function sha256(data: BufferSource): Promise<string> {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
}

const importKey = (raw: BufferSource, usage: KeyUsage) =>
  crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [usage])

// Every file has its own random key, kept only inside the encrypted vault. The
// ID is authenticated too, so stored files cannot be swapped for one another.
export async function encryptAttachment(name: string, mime: string, plain: Uint8Array<ArrayBuffer>): Promise<PreparedAttachment> {
  if (plain.byteLength === 0) throw new Error(`${name} is empty.`)
  if (plain.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${name} is larger than ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`)
  }
  const id = crypto.randomUUID()
  const key = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) }, await importKey(key, 'encrypt'), plain,
  )
  return {
    meta: {
      id, name, mime: mime || 'application/octet-stream', size: plain.byteLength, sha256: await sha256(plain),
      key: bytesToBase64(key), iv: bytesToBase64(iv), addedAt: new Date().toISOString(),
    },
    data,
  }
}

export async function decryptAttachment(meta: AttachmentMeta, data: BufferSource): Promise<ArrayBuffer> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(meta.iv) as BufferSource, additionalData: new TextEncoder().encode(meta.id) },
    await importKey(base64ToBytes(meta.key) as BufferSource, 'decrypt'), data,
  )
  if (await sha256(plain) !== meta.sha256) throw new Error('Attachment check failed.')
  return plain
}

export const attachmentsOf = (items: VaultItem[]): AttachmentMeta[] => items.flatMap((i) => i.attachments ?? [])

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

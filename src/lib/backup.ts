import type { AttachmentMeta, PreparedAttachment, VaultItem } from '../types.ts'
import { stable } from './merge.ts'
import { base64ToBytes, bytesToBase64, bytesToBuffer } from './crypto.ts'
import { decryptAttachment } from './attachments.ts'

// Version 2 holds the vault only. Version 3 adds the encrypted attachments and is
// otherwise identical, so older app versions still restore its entries.
export type BackupFile = {
  encrypted: true
  vaultBlob: string
  exportedAt: string
  version: number
  attachments?: Record<string, string>
}

export function makeBackup(vaultBlob: string, exportedAt = new Date().toISOString().slice(0, 10)): BackupFile {
  return { encrypted: true, vaultBlob, exportedAt, version: 2 }
}

type LoadFile = (id: string) => Promise<ArrayBuffer | undefined>

// Each file is decrypted and checked before it goes into a backup. A missing or
// damaged one is reported, so a backup is never thought complete when it is not.
export async function addAttachments(
  backup: BackupFile, wanted: AttachmentMeta[], load: LoadFile,
): Promise<{ backup: BackupFile; missing: string[] }> {
  if (wanted.length === 0) return { backup, missing: [] }
  const attachments: Record<string, string> = {}
  const missing: string[] = []
  for (const meta of wanted) {
    try {
      const data = await load(meta.id)
      if (!data) throw new Error('missing')
      await decryptAttachment(meta, data)
      attachments[meta.id] = bytesToBase64(new Uint8Array(data))
    } catch { missing.push(meta.name) }
  }
  return { backup: { ...backup, version: 3, attachments }, missing }
}

export function parseBackup(json: string): BackupFile {
  const data = JSON.parse(json) as Partial<BackupFile> | null
  if (!data?.encrypted || typeof data.vaultBlob !== 'string') throw new Error('Not an encrypted vault backup.')
  return data as BackupFile
}

export async function readAttachments(
  backup: BackupFile, wanted: AttachmentMeta[],
): Promise<{ files: PreparedAttachment[]; missing: AttachmentMeta[] }> {
  const files: PreparedAttachment[] = []
  const missing: AttachmentMeta[] = []
  for (const meta of wanted) {
    try {
      const data = bytesToBuffer(base64ToBytes(backup.attachments![meta.id]))
      await decryptAttachment(meta, data)
      files.push({ meta, data })
    } catch { missing.push(meta) }
  }
  return { files, missing }
}

// How a backup compares with the vault on screen.
export function compareBackup(backup: VaultItem[], current: VaultItem[]) {
  const byId = new Map(backup.map((item) => [item.id, stable(item)]))
  const missing = current.filter((item) => !byId.has(item.id)).length
  return { missing, different: current.filter((item) => byId.has(item.id) && byId.get(item.id) !== stable(item)).length }
}

import type { EncryptedBlob, VaultPayload } from '../types'

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.slice(index, index + chunkSize))
  }
  return btoa(binary)
}

export function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
}

export function bytesToBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer
}

export const LEGACY_ITERATIONS = 250_000
export const STRONG_ITERATIONS = 600_000

// The count is read from a file, so it is bounded: too low would weaken the key,
// and too high would hang the app.
export function iterationsOf(vaultBlob: string): number {
  const { version, iterations } = JSON.parse(vaultBlob) as EncryptedBlob
  if (!(version >= 2)) return LEGACY_ITERATIONS
  if (!Number.isInteger(iterations) || iterations! < LEGACY_ITERATIONS || iterations! > 5_000_000) {
    throw new Error('Unsupported vault format.')
  }
  return iterations!
}

export async function deriveKey(masterPassword: string, salt: Uint8Array, iterations = LEGACY_ITERATIONS): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(masterPassword),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function deriveBiometricWrappingKey(secret: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey('raw', bytesToBuffer(secret), { name: 'HKDF' }, false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      salt: encoder.encode('password-vault-biometric-v1'),
      info: encoder.encode('master-password-wrap'),
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

// At 250,000 iterations this writes the version 1 format, which every release can
// read. Only a vault its owner has chosen to strengthen uses version 2.
export async function encryptVault(masterPassword: string, payload: VaultPayload, iterations = LEGACY_ITERATIONS): Promise<string> {
  const encoder = new TextEncoder()
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(masterPassword, salt, iterations)
  const plaintext = encoder.encode(JSON.stringify(payload))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return JSON.stringify({
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(encrypted)),
    ...(iterations === LEGACY_ITERATIONS ? { version: 1 } : { version: 2, iterations }),
  })
}

export async function decryptVault(masterPassword: string, vaultBlob: string): Promise<VaultPayload> {
  const parsed = JSON.parse(vaultBlob) as EncryptedBlob
  if (!parsed.salt) throw new Error('Missing vault salt.')
  const salt = base64ToBytes(parsed.salt)
  const iv = base64ToBytes(parsed.iv)
  const data = base64ToBytes(parsed.data)
  const key = await deriveKey(masterPassword, salt, iterationsOf(vaultBlob))
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    data as BufferSource,
  )
  return JSON.parse(new TextDecoder().decode(decrypted))
}

export async function wrapMasterPassword(secret: Uint8Array, masterPassword: string): Promise<EncryptedBlob> {
  const encoder = new TextEncoder()
  const key = await deriveBiometricWrappingKey(secret)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(masterPassword))
  return { iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(encrypted)), version: 1 }
}

export async function unwrapMasterPassword(secret: Uint8Array, wrapped: EncryptedBlob): Promise<string> {
  const key = await deriveBiometricWrappingKey(secret)
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytesToBuffer(base64ToBytes(wrapped.iv)) },
    key,
    bytesToBuffer(base64ToBytes(wrapped.data)),
  )
  return new TextDecoder().decode(decrypted)
}

// Recovery export is deliberately independent of persistence, cloud sync and
// passkey registration. Its only output is a verified encrypted backup.
export async function createRecoveryBackup(
  currentPassword: string,
  newPassword: string,
  originalBlob: string,
): Promise<{ backup: { encrypted: true; vaultBlob: string; exportedAt: string; version: 2 }; count: number }> {
  if (newPassword.length < 16) throw new Error('Use at least 16 characters for the recovery password.')
  if (newPassword === currentPassword) throw new Error('Choose a different recovery password.')
  const payload = await decryptVault(currentPassword, originalBlob)
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('There are no saved entries in this vault to recover.')
  }
  const vaultBlob = await encryptVault(newPassword, payload, iterationsOf(originalBlob))
  const verified = await decryptVault(newPassword, vaultBlob)
  if (JSON.stringify(verified) !== JSON.stringify(payload)) {
    throw new Error('Recovery backup verification failed.')
  }
  return {
    backup: { encrypted: true, vaultBlob, exportedAt: new Date().toISOString().slice(0, 10), version: 2 },
    count: payload.items.length,
  }
}

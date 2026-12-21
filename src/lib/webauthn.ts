import type { PrfResults, WebAuthnVaultCredential } from '../types'
import { base64ToBytes, bytesToBase64, bytesToBuffer, unwrapMasterPassword, wrapMasterPassword } from './crypto'
import { WEBAUTHN_KEY } from './constants'

export function getStoredWebAuthnCredential(): WebAuthnVaultCredential | null {
  const stored = localStorage.getItem(WEBAUTHN_KEY)
  if (!stored) return null
  try {
    const parsed = JSON.parse(stored) as Partial<WebAuthnVaultCredential>
    if (!parsed.credentialId || !parsed.prfSalt || !parsed.wrappedMasterPassword) return null
    return parsed as WebAuthnVaultCredential
  } catch { return null }
}

export async function getWebAuthnPrfSecret(credentialId: Uint8Array, prfSalt: Uint8Array): Promise<Uint8Array | null> {
  const assertion = await navigator.credentials.get?.({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ id: bytesToBuffer(credentialId), type: 'public-key' }],
      timeout: 60000,
      userVerification: 'required',
      extensions: { prf: { eval: { first: bytesToBuffer(prfSalt) } } },
    } as PublicKeyCredentialRequestOptions,
  })
  const results = assertion ? ((assertion as PublicKeyCredential).getClientExtensionResults() as PrfResults) : null
  const prfSecret = results?.prf?.results?.first
  return prfSecret ? new Uint8Array(prfSecret) : null
}

// Why a passkey did not work, so the person knows what to do instead of only that it failed.
export type PasskeyProblem = 'none' | 'unsupported' | 'canceled' | 'no-key' | 'mismatch'
export type PasskeyResult<T> = { ok: T } | { problem: PasskeyProblem; detail?: string }

export const PASSKEY_PROBLEMS: Record<PasskeyProblem, string> = {
  none: 'No passkey is set up for this vault on this device.',
  unsupported: 'This browser cannot use passkeys here. Use your master password.',
  canceled: 'The passkey was canceled, timed out, or is not available on this device. Use your master password.',
  'no-key': 'The passkey responded, but this phone or browser did not return the key the vault needs (PRF). Use your master password.',
  mismatch: 'This passkey no longer matches the vault. Use your master password, then choose Replace passkey in Settings.',
}

export const passkeyMessage = (result: { problem: PasskeyProblem; detail?: string }) =>
  `${PASSKEY_PROBLEMS[result.problem]}${result.detail ? ` (${result.detail})` : ''}`

// Stores the new passkey only once it has been shown to work, so a failure leaves the
// existing one in place.
export async function registerPasskey(displayName: string, masterPassword: string): Promise<PasskeyResult<true>> {
  if (!window.PublicKeyCredential) return { problem: 'unsupported' }
  let step = 'create'
  try {
    const prfSalt = crypto.getRandomValues(new Uint8Array(32))
    const credential = await navigator.credentials.create?.({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Password Vault' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: displayName, displayName },
        pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
        timeout: 60000,
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          residentKey: 'required',
          userVerification: 'required',
          requireResidentKey: true,
        },
        extensions: { prf: { eval: { first: bytesToBuffer(prfSalt) } } },
      } as PublicKeyCredentialCreationOptions,
    })
    if (!credential) return { problem: 'canceled' }
    const credentialId = new Uint8Array((credential as PublicKeyCredential).rawId)
    step = 'confirm'
    const secret = await getWebAuthnPrfSecret(credentialId, prfSalt)
    if (!secret) return { problem: 'no-key' }
    const wrappedMasterPassword = await wrapMasterPassword(secret, masterPassword)
    localStorage.setItem(
      WEBAUTHN_KEY,
      JSON.stringify({
        credentialId: bytesToBase64(credentialId),
        prfSalt: bytesToBase64(prfSalt),
        wrappedMasterPassword,
        timestamp: Date.now(),
        version: 2,
      } satisfies WebAuthnVaultCredential),
    )
    return { ok: true }
  } catch (error) { return { problem: 'canceled', detail: `${step}: ${errorName(error)}` } }
}

export async function registerWebAuthn(displayName: string, masterPassword: string): Promise<boolean> {
  return 'ok' in await registerPasskey(displayName, masterPassword)
}

// Only the error's type, such as NotAllowedError. Its text is not shown.
const errorName = (error: unknown) => (error instanceof Error && /^[A-Za-z]+$/.test(error.name) ? error.name : 'Error')

export async function unlockWithPasskey(): Promise<PasskeyResult<string>> {
  if (!window.PublicKeyCredential) return { problem: 'unsupported' }
  const stored = getStoredWebAuthnCredential()
  if (!stored) return { problem: 'none' }
  let secret
  try { secret = await getWebAuthnPrfSecret(base64ToBytes(stored.credentialId), base64ToBytes(stored.prfSalt)) }
  catch (error) { return { problem: 'canceled', detail: errorName(error) } }
  if (!secret) return { problem: 'no-key' }
  try { return { ok: await unwrapMasterPassword(secret, stored.wrappedMasterPassword) } }
  catch { return { problem: 'mismatch' } }
}

export async function unlockMasterPasswordWithWebAuthn(): Promise<string | null> {
  const result = await unlockWithPasskey()
  return 'ok' in result ? result.ok : null
}

export function isWebAuthnAvailable(): boolean {
  return !!window.PublicKeyCredential && !!getStoredWebAuthnCredential()
}

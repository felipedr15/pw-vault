import type { SyncConfig } from '../types.ts'

export type RemoteVault = { blob: string | null; version: string | null; conditional: boolean }

export interface SyncApi {
  get(): Promise<RemoteVault>
  // Replaces the stored vault only if it is still at `expected`. Returns the new
  // version, or null when something else was saved first.
  put(blob: string, expected: string | null): Promise<string | null>
}

export class SignedOutError extends Error {}

export function checkServerUrl(value: string): string {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !local) throw new Error('The server address must start with https://.')
  return url.origin
}

export function syncApi(config: SyncConfig): SyncApi {
  const call = async (init: RequestInit = {}) => {
    const res = await fetch(`${config.workerUrl}/api/vault`, {
      ...init,
      cache: 'no-store',
      credentials: 'omit',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
    })
    if (res.status === 401) throw new SignedOutError('Signed out.')
    return res
  }
  return {
    async get() {
      const res = await call()
      if (!res.ok) throw new Error(`Sync failed (${res.status}).`)
      const data = (await res.json()) as { blob: string | null; updatedAt?: string; conditionalWrites?: boolean }
      return { blob: data.blob, version: data.updatedAt ?? null, conditional: data.conditionalWrites === true }
    },
    async put(blob, expected) {
      const res = await call({ method: 'PUT', body: JSON.stringify({ blob, expectedUpdatedAt: expected }) })
      if (res.status === 409) return null
      if (!res.ok) throw new Error(`Sync failed (${res.status}).`)
      const { updatedAt } = (await res.json()) as { updatedAt?: string }
      if (!updatedAt) throw new Error('Unexpected sync response.')
      return updatedAt
    },
  }
}

export async function signIn(url: string, username: string, password: string, register: boolean): Promise<SyncConfig> {
  const workerUrl = checkServerUrl(url)
  const res = await fetch(`${workerUrl}/api/${register ? 'register' : 'login'}`, {
    method: 'POST', credentials: 'omit',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  })
  const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string }
  if (!res.ok || !data.token) throw new Error(data.error ?? 'Connection failed.')
  return { workerUrl, token: data.token, username }
}

// Ends the session on the server too, so a copied token stops working.
export async function signOut(config: SyncConfig): Promise<void> {
  await fetch(`${config.workerUrl}/api/logout`, {
    method: 'POST', credentials: 'omit', headers: { Authorization: `Bearer ${config.token}` },
  })
}

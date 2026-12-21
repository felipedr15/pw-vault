import type { VaultItem, VaultPayload } from '../types.ts'
import { PRE_SYNC_KEY, PRE_UPGRADE_KEY, STORAGE_KEY, SYNC_STATE_KEY } from './constants.ts'
import { STRONG_ITERATIONS, decryptVault, encryptVault, iterationsOf } from './crypto.ts'
import { VAULT_SCHEMA, readItems } from './entryTypes.ts'
import { mergeItems, sameItems, stable } from './merge.ts'
import { SignedOutError } from './syncApi.ts'
import type { SyncApi } from './syncApi.ts'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
type Envelope = Omit<VaultPayload, 'items'>
// The last state this device and the server shared, still encrypted.
type SyncState = { account: string; version: string; blob: string }

export type SyncResult =
  | { status: 'synced'; conflicts: number }
  | { status: 'confirm-deletes'; count: number }
  | { status: 'unsupported' | 'signed-out' | 'password-mismatch' | 'newer-version' | 'stronger-cloud' | 'error' }

const isNewer = (payload: { schema?: unknown }) => typeof payload.schema === 'number' && payload.schema > VAULT_SCHEMA

// An unlocked vault. `items` always matches what is in storage, all changes run
// one at a time, and a change made by another tab is picked up, not overwritten.
export class VaultSession {
  items: VaultItem[]
  closed = false
  private store: Store
  private password: string
  private blob: string
  private envelope: Envelope
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(store: Store, password: string, blob: string, payload: VaultPayload) {
    this.store = store
    this.password = password
    this.blob = blob
    this.items = readItems(payload)
    this.envelope = { ...payload, items: undefined }
  }

  static async open(store: Store, password: string): Promise<VaultSession> {
    const blob = store.getItem(STORAGE_KEY)
    if (!blob) throw new Error('No vault found.')
    return new VaultSession(store, password, blob, await decryptVault(password, blob))
  }

  static async create(store: Store, password: string): Promise<VaultSession> {
    if (store.getItem(STORAGE_KEY)) throw new Error('A vault already exists.')
    const payload = { schema: VAULT_SCHEMA, items: [] }
    const blob = await encryptVault(password, payload)
    if (store.getItem(STORAGE_KEY)) throw new Error('A vault already exists.')
    // Left over from an earlier vault, this would make every synced entry look deleted.
    store.removeItem(SYNC_STATE_KEY)
    store.setItem(STORAGE_KEY, blob)
    return new VaultSession(store, password, blob, payload)
  }

  // Sets up this device from the cloud copy. Returns null if there is none.
  static async fromCloud(store: Store, password: string, api: SyncApi, account: string): Promise<VaultSession | null> {
    const remote = await api.get()
    if (!remote.blob || !remote.version) return null
    const payload = await decryptVault(password, remote.blob)
    if (store.getItem(STORAGE_KEY)) throw new Error('A vault already exists.')
    store.setItem(STORAGE_KEY, remote.blob)
    const session = new VaultSession(store, password, remote.blob, payload)
    session.saveSyncState({ account, version: remote.version, blob: remote.blob })
    return session
  }

  verify(password: string): boolean { return !this.closed && password === this.password }
  get iterations(): number { return iterationsOf(this.blob) }
  get readOnly(): boolean { return isNewer(this.envelope) }

  // Changes already queued still finish, so locking never loses a save.
  close() {
    this.closed = true
    void this.queue.finally(() => { this.password = ''; this.items = []; this.envelope = {} })
  }

  private run<T>(work: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error('The vault is locked.'))
    const result = this.queue.then(work)
    this.queue = result.catch(() => {})
    return result
  }

  private async refresh() {
    const current = this.store.getItem(STORAGE_KEY)
    if (current === null || current === this.blob) return
    let payload
    try { payload = await decryptVault(this.password, current) }
    catch { throw new Error('This vault now has a different master password. Lock it and unlock again.') }
    this.blob = current
    this.items = readItems(payload)
    this.envelope = { ...payload, items: undefined }
  }

  // Encrypts and stores, unless another tab saved in the meantime.
  private async commit(items: VaultItem[], envelope: Envelope = this.envelope): Promise<boolean> {
    if (this.readOnly) throw new Error('This vault was saved by a newer version of the app. Reload to update before editing.')
    const next: Envelope = { ...envelope, schema: VAULT_SCHEMA }
    const blob = await encryptVault(this.password, { ...next, items }, this.iterations)
    const current = this.store.getItem(STORAGE_KEY)
    if (current !== null && current !== this.blob) return false
    if (this.envelope.schema === undefined && this.items.length > 0) this.keepCopy(PRE_UPGRADE_KEY, false)
    this.write(blob)
    this.items = items
    this.envelope = next
    return true
  }

  private write(blob: string) {
    this.store.setItem(STORAGE_KEY, blob)
    this.blob = blob
  }

  // Keeps the encrypted vault as it is now. Best effort: a full disk must not block saving.
  private keepCopy(key: string, replace: boolean) {
    if (!replace && this.store.getItem(key)) return
    try { this.store.setItem(key, this.blob) } catch { /* no room for the extra copy */ }
  }

  // Opens a backup made with this vault's master password.
  decrypt(blob: string): Promise<VaultPayload> { return this.run(() => decryptVault(this.password, blob)) }

  // The stored vault, read back and compared with what is on screen.
  verifiedBlob(): Promise<string> {
    return this.run(async () => {
      await this.refresh()
      const items = readItems(await decryptVault(this.password, this.blob))
      if (stable(items) !== stable(this.items)) throw new Error('Verification failed.')
      return this.blob
    })
  }

  strengthen(): Promise<void> { return this.reencrypt(this.password, STRONG_ITERATIONS) }

  // For passkey registration, which wraps the password.
  wrapPassword<T>(wrap: (password: string) => Promise<T>): Promise<T> { return this.run(() => wrap(this.password)) }

  reload(): Promise<void> { return this.run(() => this.refresh()) }

  update(change: (items: VaultItem[]) => VaultItem[]): Promise<void> {
    return this.run(async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await this.refresh()
        if (await this.commit(change(this.items))) return
      }
      throw new Error('Another tab keeps changing this vault. Close it and try again.')
    })
  }

  // Re-encrypts the vault and every encrypted copy this app keeps on the device.
  // Everything is prepared and checked before anything is replaced.
  reencrypt(password: string, iterations = this.iterations): Promise<void> {
    return this.run(async () => {
      await this.refresh()
      if (this.readOnly) throw new Error('This vault was saved by a newer version of the app. Reload to update.')
      const convert = async (blob: string) => {
        const payload = await decryptVault(this.password, blob)
        const next = await encryptVault(password, payload, iterations)
        if (stable(await decryptVault(password, next)) !== stable(payload)) throw new Error('Verification failed.')
        return next
      }
      const vault = await convert(this.blob)
      const copies: [string, string][] = []
      for (const key of [PRE_UPGRADE_KEY, PRE_SYNC_KEY]) {
        const old = this.store.getItem(key)
        try { if (old) copies.push([key, await convert(old)]) } catch { /* from another password: leave it alone */ }
      }
      const state = this.syncState()
      const base = state && await convert(state.blob).catch(() => null)
      const current = this.store.getItem(STORAGE_KEY)
      if (current !== null && current !== this.blob) throw new Error('The vault changed in another tab. Try again.')
      this.write(vault)
      this.password = password
      for (const [key, blob] of copies) {
        try { this.store.setItem(key, blob) } catch { /* no room: the older copy stays */ }
      }
      if (state && base) this.saveSyncState({ ...state, blob: base })
      else this.store.removeItem(SYNC_STATE_KEY)
    })
  }

  private syncState(account?: string): SyncState | null {
    try {
      const state = JSON.parse(this.store.getItem(SYNC_STATE_KEY) ?? 'null') as SyncState | null
      return state?.version && state.blob && (!account || state.account === account) ? state : null
    } catch { return null }
  }

  // Without this record the next sync still works. It only stops recognizing deletions.
  private saveSyncState(state: SyncState) {
    try { this.store.setItem(SYNC_STATE_KEY, JSON.stringify(state)) }
    catch { this.store.removeItem(SYNC_STATE_KEY) }
  }

  sync(api: SyncApi, account: string, deletes: 'ask' | 'apply' | 'undo' = 'ask'): Promise<SyncResult> {
    return this.run(async () => {
      try { return await this.syncNow(api, account, deletes) }
      catch (error) { return { status: error instanceof SignedOutError ? 'signed-out' : 'error' } as const }
    })
  }

  private async syncNow(api: SyncApi, account: string, deletes: 'ask' | 'apply' | 'undo'): Promise<SyncResult> {
    let conflicts = 0
    for (let attempt = 0; attempt < 5 && !this.closed; attempt += 1) {
      const remote = await api.get()
      // Without conditional writes, saving could erase a change from another device.
      if (!remote.conditional) return { status: 'unsupported' }
      await this.refresh()
      if (this.readOnly) return { status: 'newer-version' }
      const state = this.syncState(account)

      if (remote.blob !== null) {
        const unchanged = state?.version === remote.version
        if (unchanged && state?.blob === this.blob) return { status: 'synced', conflicts }
        // Versions only go up. A lower one means the server was restored from an older
        // copy, so entries missing there were not deleted by anyone.
        const wentBack = state !== null && !(Date.parse(remote.version!) >= Date.parse(state.version))
        const base = state && !wentBack ? await decryptVault(this.password, state.blob).catch(() => null) : null
        let theirs
        // An unchanged remote may still be under the previous master password.
        try { theirs = unchanged && base ? base : await decryptVault(this.password, remote.blob) }
        catch { return { status: 'password-mismatch' } }
        if (isNewer(theirs)) return { status: 'newer-version' }
        // Uploading would weaken the cloud copy again, and converting this device
        // cannot be undone, so its owner has to confirm that here.
        const [here, there] = [this.iterations, iterationsOf(remote.blob)]
        if (there > here) return { status: 'stronger-cloud' }

        const remoteItems = readItems(theirs)
        const merged = mergeItems(base && readItems(base), this.items, remoteItems, deletes === 'undo')
        const kept = new Set(merged.items.map((i) => i.id))
        const all = new Set([...this.items, ...remoteItems].map((i) => i.id))
        const gone = [...all].filter((id) => !kept.has(id)).length
        if (deletes === 'ask' && gone >= 5 && gone > all.size / 2) return { status: 'confirm-deletes', count: gone }

        if (!sameItems(merged.items, this.items)) {
          this.keepCopy(PRE_SYNC_KEY, true)
          if (!(await this.commit(merged.items, { ...theirs, ...this.envelope }))) continue
          conflicts += merged.conflicts
        }
        if (!unchanged && there === here && sameItems(merged.items, remoteItems)) {
          this.saveSyncState({ account, version: remote.version!, blob: this.blob })
          return { status: 'synced', conflicts }
        }
      }
      const sent = this.blob
      const version = await api.put(sent, remote.blob === null ? null : remote.version)
      if (version) {
        this.saveSyncState({ account, version, blob: sent })
        return { status: 'synced', conflicts }
      }
    }
    return { status: 'error' }
  }
}

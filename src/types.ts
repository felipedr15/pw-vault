export type VaultItem = {
  id: string
  title: string
  username: string
  password: string
  website: string
  notes: string
  tags: string[]
  updatedAt: string
  // Added in schema 2. All optional, so version 1 entries stay valid and older
  // clients, which spread unknown properties, keep them. `type` is a plain
  // string because a newer client may have written one this version lacks.
  type?: string
  fields?: Record<string, string>
  favorite?: boolean
  attachments?: AttachmentMeta[]
  createdAt?: string
  passwordUpdatedAt?: string
}

// Lives inside the encrypted vault. The file itself is stored separately,
// encrypted under `key`, so the stored ciphertext is useless without the vault.
export type AttachmentMeta = {
  id: string
  name: string
  mime: string
  size: number
  sha256: string
  key: string
  iv: string
  addedAt: string
}

export type PreparedAttachment = { meta: AttachmentMeta; data: ArrayBuffer }

// Unknown top-level properties must survive a load and save.
export type VaultPayload = {
  items: VaultItem[]
  schema?: number
  [key: string]: unknown
}

export type EncryptedBlob = {
  salt?: string
  // PBKDF2 iterations, from version 2. Version 1 always uses 250,000.
  iterations?: number
  iv: string
  data: string
  version: number
}

export type WebAuthnVaultCredential = {
  credentialId: string
  prfSalt: string
  wrappedMasterPassword: EncryptedBlob
  timestamp: number
  version: number
}

export type PrfResults = AuthenticationExtensionsClientOutputs & {
  prf?: {
    enabled?: boolean
    results?: {
      first?: ArrayBuffer
    }
  }
}

export type SortOrder = 'alpha' | 'recent'

export type SyncConfig = {
  workerUrl: string
  token: string
  username: string
}

export type ModalMode = 'view' | 'add' | 'edit' | 'change-password' | 'recovery-export' | 'backup-password' | 'strengthen' | null

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export type EntryFormData = {
  type: string
  title: string
  username: string
  password: string
  website: string
  notes: string
  tags: string[]
  favorite: boolean
  fields: Record<string, string>
  attachments: AttachmentMeta[]
}

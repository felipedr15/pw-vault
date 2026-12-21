import type { EntryFormData, VaultItem, VaultPayload } from '../types.ts'

export const VAULT_SCHEMA = 2

// Keys that already exist on every entry. Any other key is stored in `fields`.
const BASE_KEYS = ['username', 'password', 'website'] as const
type BaseKey = (typeof BASE_KEYS)[number]
const isBaseKey = (key: string): key is BaseKey => (BASE_KEYS as readonly string[]).includes(key)

export type FieldDef = {
  key: string
  label: string
  secret?: boolean
  // The value that quick copy uses.
  primary?: boolean
  required?: boolean
  generate?: boolean
  input?: 'text' | 'multiline' | 'date' | 'url'
  options?: string[]
  placeholder?: string
}

export type EntryTypeDef = {
  id: string
  label: string
  plural: string
  icon: string
  // Asks for fresh authentication before a secret is shown or copied.
  sensitive?: boolean
  subtitle: string[]
  fields: FieldDef[]
}

export const ENTRY_TYPES: EntryTypeDef[] = [
  {
    id: 'login', label: 'Login', plural: 'Logins', icon: '🔑', subtitle: ['username', 'website'],
    fields: [
      { key: 'username', label: 'Username' },
      { key: 'password', label: 'Password', secret: true, primary: true, required: true, generate: true },
      { key: 'website', label: 'Website', input: 'url', placeholder: 'https://' },
    ],
  },
  {
    id: 'bitlocker', label: 'BitLocker key', plural: 'BitLocker keys', icon: '💽', sensitive: true, subtitle: ['device', 'drive', 'keyId'],
    fields: [
      { key: 'device', label: 'Computer', placeholder: 'Example: Office laptop' },
      { key: 'drive', label: 'Drive', placeholder: 'Example: C: or USB backup' },
      { key: 'keyId', label: 'Key ID', placeholder: '1A2B3C4D-…' },
      { key: 'recoveryKey', label: 'Recovery password', secret: true, primary: true, required: true, placeholder: '48 digits, copied from Windows' },
    ],
  },
  {
    id: 'mfa-codes', label: 'MFA recovery codes', plural: 'MFA recovery codes', icon: '🛟', sensitive: true, subtitle: ['username', 'website'],
    fields: [
      { key: 'username', label: 'Account' },
      { key: 'website', label: 'Website', input: 'url', placeholder: 'https://' },
      { key: 'codes', label: 'Recovery codes', secret: true, primary: true, required: true, input: 'multiline', placeholder: 'One code per line' },
    ],
  },
  {
    id: 'api', label: 'API credential', plural: 'API credentials', icon: '🧩', sensitive: true, subtitle: ['keyId', 'environment'],
    fields: [
      { key: 'keyId', label: 'Key or client ID' },
      { key: 'secret', label: 'Secret or token', secret: true, primary: true, required: true, input: 'multiline' },
      { key: 'environment', label: 'Environment', placeholder: 'Example: production' },
      { key: 'website', label: 'Service URL', input: 'url', placeholder: 'https://' },
      { key: 'expires', label: 'Expires', input: 'date' },
    ],
  },
  {
    id: 'license', label: 'Software license', plural: 'Software licenses', icon: '🏷️', subtitle: ['version', 'licensedTo'],
    fields: [
      { key: 'licenseKey', label: 'License key', secret: true, primary: true, required: true, input: 'multiline' },
      { key: 'version', label: 'Version or edition' },
      { key: 'licensedTo', label: 'Licensed to' },
      { key: 'orderNumber', label: 'Order number' },
      { key: 'website', label: 'Website', input: 'url', placeholder: 'https://' },
      { key: 'expires', label: 'Expires', input: 'date' },
    ],
  },
  {
    id: 'note', label: 'Secure note', plural: 'Secure notes', icon: '📝', subtitle: [],
    fields: [],
  },
  {
    id: 'backup', label: 'Backup encryption', plural: 'Backup encryption', icon: '🗄️', sensitive: true, subtitle: ['software', 'location'],
    fields: [
      { key: 'software', label: 'Backup software or format' },
      { key: 'location', label: 'Backup location' },
      { key: 'username', label: 'Username' },
      { key: 'password', label: 'Encryption password', secret: true, primary: true, required: true, generate: true },
    ],
  },
  {
    id: 'wifi', label: 'Wi-Fi network', plural: 'Wi-Fi networks', icon: '📶', subtitle: ['ssid', 'security'],
    fields: [
      { key: 'ssid', label: 'Network name (SSID)', required: true },
      { key: 'password', label: 'Password', secret: true, primary: true, generate: true },
      { key: 'security', label: 'Security', options: ['WPA3', 'WPA2/WPA3', 'WPA2', 'WPA', 'WEP', 'Open'] },
    ],
  },
  {
    id: 'file', label: 'File or signing key', plural: 'Files and signing keys', icon: '📎', sensitive: true, subtitle: ['alias'],
    fields: [
      { key: 'alias', label: 'Key alias' },
      { key: 'password', label: 'Keystore or file password', secret: true, primary: true, generate: true },
      { key: 'keyPassword', label: 'Key password', secret: true, generate: true },
      { key: 'fingerprint', label: 'Certificate fingerprint' },
    ],
  },
]

const LOGIN = ENTRY_TYPES[0]
const BY_ID = new Map(ENTRY_TYPES.map((t) => [t.id, t]))
const KNOWN_FIELDS = new Map(ENTRY_TYPES.flatMap((t) => t.fields).map((f) => [f.key, f]))

// Entries written before types existed have none and are logins.
export function typeOf(item: { type?: string }): EntryTypeDef {
  if (!item.type) return LOGIN
  return BY_ID.get(item.type) ?? {
    id: item.type, label: 'Other', plural: 'Other', icon: '📦', sensitive: true, subtitle: [], fields: [],
  }
}

type FieldSource = Pick<VaultItem, BaseKey | 'type' | 'fields'>

export function getField(item: FieldSource, key: string): string {
  return (isBaseKey(key) ? item[key] : item.fields?.[key]) ?? ''
}

export function setField<T extends FieldSource>(item: T, key: string, value: string): T {
  return isBaseKey(key) ? { ...item, [key]: value } : { ...item, fields: { ...item.fields, [key]: value } }
}

// The fields of the entry's type, then any other field that holds a value. After
// a type change, or with data from a newer version, nothing is silently hidden.
export function fieldsFor(item: FieldSource): FieldDef[] {
  const own = typeOf(item).fields
  const seen = new Set(own.map((f) => f.key))
  const extra = [...BASE_KEYS, ...Object.keys(item.fields ?? {})]
    .filter((key) => !seen.has(key) && getField(item, key) !== '')
    .map((key) => {
      const known = KNOWN_FIELDS.get(key)
      return known
        ? { ...known, primary: false, required: false }
        : { key, label: key, secret: true, input: 'multiline' as const }
    })
  return [...own, ...extra]
}

export function primarySecret(item: FieldSource): { label: string; value: string } | null {
  const def = typeOf(item).fields.find((f) => f.primary)
  const value = def ? getField(item, def.key) : ''
  return def && value ? { label: def.label, value } : null
}

export function subtitleOf(item: FieldSource): string {
  const def = typeOf(item)
  return def.subtitle.map((key) => getField(item, key)).find(Boolean) ?? def.label
}

const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value))

// Makes a stored entry safe to display and search. It fills gaps only: it never
// drops a property, and never adds a type to an older entry.
export function normalizeItem(raw: VaultItem): VaultItem {
  const item: VaultItem = {
    ...raw,
    title: text(raw.title), username: text(raw.username), password: text(raw.password),
    website: text(raw.website), notes: text(raw.notes),
    tags: Array.isArray(raw.tags) ? raw.tags : [],
  }
  if (raw.fields !== undefined) {
    item.fields = Object.fromEntries(Object.entries(raw.fields ?? {}).map(([k, v]) => [k, text(v)]))
  }
  if (raw.attachments !== undefined && !Array.isArray(raw.attachments)) item.attachments = []
  return item
}

// Entries need unique IDs to be edited and merged. A missing or repeated one is
// replaced the same way on every load, so no entry hides behind another.
export function readItems(payload: VaultPayload): VaultItem[] {
  const seen = new Set<string>()
  return (Array.isArray(payload.items) ? payload.items : []).map((raw, index) => {
    const item = normalizeItem(raw)
    const base = item.id || `entry-${index + 1}`
    let id = base
    for (let n = 2; seen.has(id); n += 1) id = `${base}~${n}`
    seen.add(id)
    return { ...item, id }
  })
}

export function toFormData(item?: VaultItem, type = 'login'): EntryFormData {
  return {
    type: item ? typeOf(item).id : type,
    title: item?.title ?? '', username: item?.username ?? '', password: item?.password ?? '',
    website: item?.website ?? '', notes: item?.notes ?? '', tags: [...(item?.tags ?? [])],
    favorite: item?.favorite ?? false,
    fields: { ...item?.fields },
    attachments: [...(item?.attachments ?? [])],
  }
}

// Builds the entry to store. Unknown properties of an edited entry are kept.
export function applyForm(existing: VaultItem | undefined, form: EntryFormData, now: string): VaultItem {
  const fields = Object.fromEntries(
    Object.entries(form.fields).filter(([key, value]) => value !== '' || existing?.fields?.[key] !== undefined),
  )
  const next: VaultItem = {
    ...existing,
    id: existing?.id ?? crypto.randomUUID(),
    title: form.title, username: form.username, password: form.password,
    website: form.website, notes: form.notes, tags: form.tags,
    type: form.type, favorite: form.favorite, fields, attachments: form.attachments,
    createdAt: existing ? existing.createdAt : now,
    passwordUpdatedAt: !existing || existing.password !== form.password
      ? now
      : existing.passwordUpdatedAt ?? existing.updatedAt,
    updatedAt: now,
  }
  // An optional property the entry never had, still at its default, is not a
  // change. Writing it would look like an edit when merging with another device.
  const unset = { type: form.type === 'login', favorite: !form.favorite, fields: Object.keys(fields).length === 0, attachments: form.attachments.length === 0 }
  for (const [key, isDefault] of Object.entries(unset) as [keyof typeof unset, boolean][]) {
    if (existing && existing[key] === undefined && isDefault) delete next[key]
  }
  if (next.createdAt === undefined) delete next.createdAt
  return next
}

export function missingField(form: EntryFormData): string | null {
  if (!form.title.trim()) return 'Title'
  if (form.type === 'note' && !form.notes.trim()) return 'Note'
  if (form.type === 'file' && form.attachments.length === 0 && !form.password) return 'A file or password'
  return typeOf(form).fields.find((f) => f.required && !getField(form, f.key).trim())?.label ?? null
}

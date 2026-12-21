export const STORAGE_KEY = 'password_vault_blob_v1'
export const WEBAUTHN_KEY = 'password_vault_webauthn'
export const SYNC_KEY = 'password_vault_sync_v1'
export const THEME_KEY = 'password_vault_theme'
export const LOCK_KEY = 'password_vault_lock_minutes'
// Encrypted copy of the vault exactly as it was before this version first saved it.
export const PRE_UPGRADE_KEY = 'password_vault_pre_v2_backup'
// Encrypted copy of the vault from just before sync last changed it.
export const PRE_SYNC_KEY = 'password_vault_pre_sync_v1'
// Date of the last backup, for reminders. Not secret.
export const LAST_BACKUP_KEY = 'password_vault_last_backup'
export const SYNC_STATE_KEY = 'password_vault_sync_state_v1'

// Strengthening cannot be undone and rules out going back to an earlier release, so
// it stays off until a build turns it on: VITE_ALLOW_STRENGTHEN=yes npm run build
export const ALLOW_STRENGTHEN = import.meta.env?.VITE_ALLOW_STRENGTHEN === 'yes'

export const TAG_OPTIONS = ['Bills', 'Banking', 'Work', 'Personal', 'Social', 'Shopping']

export const isPhone = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

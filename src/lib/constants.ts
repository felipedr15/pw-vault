export const STORAGE_KEY = 'password_vault_blob_v1'
export const WEBAUTHN_KEY = 'password_vault_webauthn'
export const SYNC_KEY = 'password_vault_sync_v1'
export const THEME_KEY = 'password_vault_theme'
// Encrypted copy of the vault exactly as it was before this version first saved it.
export const PRE_UPGRADE_KEY = 'password_vault_pre_v2_backup'

export const PASSWORD_GROUPS = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnpqrstuvwxyz',
  '23456789',
  '!@#$%&*?',
]

export const TAG_OPTIONS = ['Bills', 'Banking', 'Work', 'Personal', 'Social', 'Shopping']

export const isPhone = window.matchMedia('(pointer: coarse)').matches

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import './App.css'

import type { AttachmentMeta, BeforeInstallPromptEvent, EntryFormData, ModalMode, PreparedAttachment, SortOrder, SyncConfig, VaultItem, VaultPayload } from './types'
import { ALLOW_STRENGTHEN, LAST_BACKUP_KEY, LOCK_KEY, PRE_SYNC_KEY, PRE_UPGRADE_KEY, STORAGE_KEY, SYNC_KEY, WEBAUTHN_KEY, isPhone } from './lib/constants'
import { decryptVault } from './lib/crypto'
import { VaultSession } from './lib/vaultSession'
import type { SyncResult } from './lib/vaultSession'
import { signIn, signOut, syncApi } from './lib/syncApi'
import { applyEdit } from './lib/merge'
import { isWebAuthnAvailable, passkeyMessage, registerPasskey, unlockWithPasskey } from './lib/webauthn'
import { copyToClipboard, lazyLoadXLSX, saveAs } from './lib/utils'
import { countReplaced, mergeRestoredItems } from './lib/restore'
import { ENTRY_TYPES, applyForm, readItems, toFormData, typeOf } from './lib/entryTypes'
import { HEALTH_CHECKS, vaultHealth } from './lib/health'
import type { HealthCheck } from './lib/health'
import { countBy, filterItems } from './lib/filter'
import { reuseGroups } from './lib/reuse'
import { itemsFromGrid, mergeImportedItems } from './lib/importRows'
import { attachmentsOf, decryptAttachment } from './lib/attachments'
import { deleteFiles, loadFile, saveFiles } from './lib/attachmentStore'
import { addAttachments, compareBackup, makeBackup, parseBackup, readAttachments } from './lib/backup'
import type { BackupFile } from './lib/backup'
import { useTheme } from './hooks/useTheme'
import { useAutoLock } from './hooks/useAutoLock'

import { LockScreen } from './components/LockScreen'
import { Sidebar } from './components/Sidebar'
import type { View } from './components/Sidebar'
import { FilterChips } from './components/FilterChips'
import { Dashboard } from './components/Dashboard'
import { BitLockerPage } from './components/BitLockerPage'
import { SettingsPage } from './components/SettingsPage'
import type { SafetyCopy } from './components/SettingsPage'
import { TopBar } from './components/TopBar'
import { ItemCard } from './components/ItemCard'
import { ItemDetail } from './components/ItemDetail'
import { EntryForm } from './components/EntryForm'
import { SyncPanel } from './components/SyncPanel'
import { Modal } from './components/Modal'
import { ChangePasswordForm } from './components/ChangePasswordForm'
import { StrengthenForm } from './components/StrengthenForm'
import { Generator } from './components/Generator'
import { RecoveryExportForm } from './components/RecoveryExportForm'
import { ReauthForm } from './components/ReauthForm'
import { BackupPasswordForm } from './components/BackupPasswordForm'

// Sensitive actions ask for the password or passkey again after this long.
const FRESH_MS = 2 * 60_000

const SYNC_MESSAGES: Record<Exclude<SyncResult['status'], 'synced' | 'confirm-deletes'>, string> = {
  unsupported: 'Sync is paused: the server needs an update before it can save safely. Your entries are on this device.',
  'signed-out': 'Sync is signed out. Disconnect, then connect again.',
  'password-mismatch': 'The cloud copy uses a different master password, so nothing was synced. If you changed it on another device, change it here to match.',
  'stronger-cloud': 'Encryption was strengthened on another device. To go on syncing, open Settings here and choose Strengthen encryption.',
  'newer-version': 'The cloud copy was saved by a newer version of the app. Reload to update.',
  error: 'Sync failed. Your entries are safe on this device.',
}

type OpenBackup = { purpose: 'restore' | 'check'; filename: string; backup: BackupFile }

const SAFETY_COPIES: SafetyCopy[] = [
  { key: PRE_UPGRADE_KEY, label: 'Copy from before the upgrade' },
  { key: PRE_SYNC_KEY, label: 'Copy from before the last sync change' },
]
const storedCopies = () => SAFETY_COPIES.filter((c) => localStorage.getItem(c.key))

const storedLockMinutes = () => {
  const minutes = Number(localStorage.getItem(LOCK_KEY))
  return [1, 3, 5, 15, 30].includes(minutes) ? minutes : isPhone ? 3 : 15
}

// App shortcuts open a page directly, for example /?view=generator.
const startView = (): View => {
  const wanted = new URLSearchParams(window.location.search).get('view')
  return wanted === 'generator' || wanted === 'bitlocker' ? wanted : 'dashboard'
}

const MODAL_LABELS: Record<Exclude<ModalMode, null>, string> = {
  view: 'Entry', add: 'Add entry', edit: 'Edit entry', 'change-password': 'Change master password',
  'recovery-export': 'Recovery Export', 'backup-password': 'Backup password',
  strengthen: 'Strengthen encryption',
}

const accountOf = (config: SyncConfig) => `${config.workerUrl}|${config.username}`
const messageOf = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback)

function App() {
  const [session, setSession] = useState<VaultSession | null>(null)
  const [unlockError, setUnlockError] = useState('')
  const [items, setItems] = useState<VaultItem[]>([])
  const [query, setQuery] = useState('')
  const [lockMinutes, setLockMinutes] = useState(storedLockMinutes)
  const [toast, setToast] = useState('')
  const [importStatus, setImportStatus] = useState('')
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [webauthnAvailable, setWebauthnAvailable] = useState(isWebAuthnAvailable)
  const [sortOrder, setSortOrder] = useState<SortOrder>('alpha')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [view, setView] = useState<View>(startView)
  const [draftType, setDraftType] = useState('login')
  const [lastBackup, setLastBackup] = useState(() => localStorage.getItem(LAST_BACKUP_KEY))
  const [copies, setCopies] = useState(storedCopies)
  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [selectedItem, setSelectedItem] = useState<VaultItem | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftPassword, setDraftPassword] = useState('')
  const [openBackup, setOpenBackup] = useState<OpenBackup | null>(null)
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(() => {
    try {
      const stored = localStorage.getItem(SYNC_KEY)
      return stored ? (JSON.parse(stored) as SyncConfig) : null
    } catch { return null }
  })
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const [syncMessage, setSyncMessage] = useState('')
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncError, setSyncError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const backupFileRef = useRef<HTMLInputElement>(null)
  const backupPurpose = useRef<OpenBackup['purpose']>('restore')
  const [hasVault, setHasVault] = useState(() => Boolean(localStorage.getItem(STORAGE_KEY)))
  const lastAuth = useRef(0)
  const [reauth, setReauth] = useState<{ done: (ok: boolean) => void } | null>(null)

  const { theme, toggleTheme } = useTheme()
  const isLocked = session === null

  // ── Lock & Unlock ──

  const lockNow = useCallback(() => {
    session?.close()
    reauth?.done(false)
    lastAuth.current = 0
    setSession(null)
    setReauth(null)
    setItems([])
    setEditingId(null)
    setDraftPassword('')
    setOpenBackup(null)
    setQuery('')
    setImportStatus('')
    setSyncStatus('idle')
    setSyncMessage('')
    setSyncOpen(false)
    setModalMode(null)
    setSelectedItem(null)
    setSelectedCategory('all')
    setView('dashboard')
  }, [session, reauth])

  useAutoLock(isLocked, lockMinutes, lockNow)

  // Resolves to true at once after a recent sign-in, otherwise asks for one.
  const confirmUser = (): Promise<boolean> => {
    if (Date.now() - lastAuth.current < FRESH_MS) return Promise.resolve(true)
    return new Promise((resolve) => {
      setReauth({
        done: (ok) => {
          if (ok) lastAuth.current = Date.now()
          setReauth(null)
          resolve(ok)
        },
      })
    })
  }

  // ── Sync ──

  const runSync = async (vault: VaultSession, config: SyncConfig, deletes: 'ask' | 'apply' | 'undo' = 'ask'): Promise<SyncResult['status']> => {
    setSyncStatus('syncing')
    const result = await vault.sync(syncApi(config), accountOf(config), deletes).catch(() => ({ status: 'error' }) as const)
    if (vault.closed) return result.status
    setItems(vault.items)
    if (result.status === 'confirm-deletes') {
      const apply = window.confirm(`Syncing would delete ${result.count} entries, more than half of this vault. Press OK to delete them everywhere, or Cancel to keep them.`)
      return runSync(vault, config, apply ? 'apply' : 'undo')
    }
    setSyncStatus(result.status === 'synced' ? 'synced' : 'error')
    setSyncMessage(result.status === 'synced' ? '' : SYNC_MESSAGES[result.status])
    if (result.status === 'synced' && result.conflicts) {
      setImportStatus(`${result.conflicts} entries were changed on two devices. Both versions are kept: search for “conflict copy”.`)
    }
    return result.status
  }

  // The only way entries change: the session applies `change` to the latest data.
  const save = async (change: (items: VaultItem[]) => VaultItem[]) => {
    if (!session) throw new Error('The vault is locked.')
    await session.update(change)
    if (session.closed) return
    setItems(session.items)
    if (syncConfig) void runSync(session, syncConfig)
  }

  const disconnectSync = () => {
    if (syncConfig) void signOut(syncConfig).catch(() => {})
    localStorage.removeItem(SYNC_KEY)
    setSyncConfig(null)
    setSyncStatus('idle')
    setSyncMessage('')
  }

  const handleSyncSubmit = async (url: string, username: string, password: string, isRegistering: boolean) => {
    setSyncError('')
    if (!session || !(await confirmUser())) return
    try {
      const config = await signIn(url, username, password, isRegistering)
      localStorage.setItem(SYNC_KEY, JSON.stringify(config))
      setSyncConfig(config)
      setSyncOpen(false)
      setToast(`Sync ${isRegistering ? 'enabled' : 'connected'}`)
      await runSync(session, config)
    } catch (error) {
      setSyncError(error instanceof TypeError ? 'Could not reach that server. Check the address and try again.' : messageOf(error, 'Connection failed.'))
    }
  }

  // ── Vault Operations ──

  const startSession = (vault: VaultSession) => {
    lastAuth.current = Date.now()
    setSession(vault)
    setItems(vault.items)
    setHasVault(true)
    setUnlockError('')
  }

  const handleCreateVault = async (password: string) => {
    try { startSession(await VaultSession.create(localStorage, password)) }
    catch (error) { setUnlockError(messageOf(error, 'Could not create the vault.')) }
  }

  const unlockWith = async (password: string): Promise<boolean> => {
    try {
      if (localStorage.getItem(STORAGE_KEY)) {
        const vault = await VaultSession.open(localStorage, password)
        startSession(vault)
        if (syncConfig) void runSync(vault, syncConfig)
        return true
      }
      // No vault on this device, but sync is set up: start from the cloud copy.
      const vault = syncConfig && await VaultSession.fromCloud(localStorage, password, syncApi(syncConfig), accountOf(syncConfig))
      if (vault) {
        startSession(vault)
        setSyncStatus('synced')
        setImportStatus(`Restored ${vault.items.length} entries from cloud.`)
        return true
      }
    } catch { /* a wrong password and a damaged vault look the same */ }
    setUnlockError('Could not unlock vault.')
    return false
  }

  const handleUnlockBiometric = async () => {
    const result = await unlockWithPasskey()
    if (!('ok' in result)) { setUnlockError(passkeyMessage(result)); return }
    if (await unlockWith(result.ok)) setToast('Unlocked with biometric')
  }

  // ── Entry CRUD ──

  const closeModal = useCallback(() => {
    setModalMode(null)
    setSelectedItem(null)
    setEditingId(null)
    setDraftPassword('')
    setOpenBackup(null)
  }, [])

  // A conflict copy can share a file with its original, so only unused ones go.
  const dropUnusedFiles = async (candidates: AttachmentMeta[] = []) => {
    if (!session || session.closed) return
    const used = new Set(attachmentsOf(session.items).map((a) => a.id))
    await deleteFiles(candidates.map((a) => a.id).filter((id) => !used.has(id))).catch(() => {})
  }

  const handleSaveEntry = async (formData: EntryFormData, newFiles: PreparedAttachment[]) => {
    // The entry as it was when the form opened, so a change made elsewhere since then is merged.
    const existing = (editingId && selectedItem) || undefined
    if (!existing) {
      const duplicate = items.find(
        (item) =>
          item.title.toLowerCase() === formData.title.toLowerCase() &&
          item.username.toLowerCase() === formData.username.toLowerCase(),
      )
      if (duplicate && !window.confirm(`"${formData.title}" with this username already exists. Add anyway?`)) return
    }
    const saved = applyForm(existing, formData, new Date().toISOString())
    // Files first: an entry must never point to a file that was not stored.
    await saveFiles(newFiles)
    try {
      await save((current) => (existing ? applyEdit(current, existing, saved) : [saved, ...current]))
    } catch (error) {
      await deleteFiles(newFiles.map((f) => f.meta.id)).catch(() => {})
      throw error
    }
    await dropUnusedFiles(existing?.attachments)
    closeModal()
    setToast(existing ? 'Entry updated' : 'Entry saved')
  }

  const deleteEntry = async (id: string, title: string) => {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return
    const removed = items.find((item) => item.id === id)
    try { await save((current) => current.filter((item) => item.id !== id)) }
    catch (error) { setToast(messageOf(error, 'Could not delete. Nothing was changed.')); return }
    await dropUnusedFiles(removed?.attachments)
    closeModal()
    setToast('Entry deleted')
  }

  const toggleFavorite = async (item: VaultItem) => {
    const change = (current: VaultItem): VaultItem => ({
      ...current, favorite: !item.favorite,
      // Keeps the date the password last changed, because saving moves updatedAt.
      passwordUpdatedAt: current.passwordUpdatedAt ?? current.updatedAt, updatedAt: new Date().toISOString(),
    })
    try { await save((current) => current.map((i) => (i.id === item.id ? change(i) : i))) }
    catch (error) { setToast(messageOf(error, 'Could not save.')) }
  }

  const downloadAttachment = async (file: AttachmentMeta) => {
    if (!(await confirmUser())) return
    try {
      const data = await loadFile(file.id)
      if (!data) { setToast('This file is not on this device. Restore it from a backup.'); return }
      // Always a generic type, so a browser never opens the file in this site.
      saveAs(await decryptAttachment(file, data), file.name, 'application/octet-stream')
    } catch { setToast('This file is damaged and cannot be opened.') }
  }

  const openAddForm = (type = 'login') => {
    setDraftType(type)
    setEditingId(null)
    setModalMode('add')
  }

  const changeLockMinutes = (minutes: number) => {
    localStorage.setItem(LOCK_KEY, String(minutes))
    setLockMinutes(minutes)
  }

  const showFilter = (filter: string) => {
    setSelectedCategory(filter)
    setQuery('')
    setView('items')
  }

  const showView = (next: View) => {
    if (next === 'items') setSelectedCategory('all')
    if (next === 'settings') setCopies(storedCopies())
    setView(next)
    window.scrollTo(0, 0)
  }

  const saveGenerated = (value: string) => {
    setDraftPassword(value)
    openAddForm()
  }

  const openItemDetail = (item: VaultItem) => {
    setSelectedItem(item)
    setModalMode('view')
  }

  const startEditEntry = async (item: VaultItem) => {
    // The form can show every secret of the entry.
    if (typeOf(item).sensitive && !(await confirmUser())) return
    setSelectedItem(item)
    setEditingId(item.id)
    setModalMode('edit')
  }

  // ── Clipboard ──

  const copyText = async (value: string, label: string, sensitive = false) => {
    if (sensitive && !(await confirmUser())) return
    setToast(await copyToClipboard(value) ? `${label} copied — clears in 30s` : 'Could not copy. Clipboard access was refused.')
  }

  // ── Import / Export ──

  const handleExcelImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    try {
      const { read, utils } = await lazyLoadXLSX()
      const workbook = read(await file.arrayBuffer())
      const rows = workbook.SheetNames.flatMap((name) =>
        itemsFromGrid(utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: '' })))
      if (rows.length === 0) {
        setImportStatus('No rows with password data were found. Check that a sheet has Password and Username columns.')
      } else {
        const { added, skipped } = mergeImportedItems(items, rows)
        await save((current) => mergeImportedItems(current, rows).items)
        setImportStatus(`Imported ${added} entries from ${file.name}.${skipped ? ` Skipped ${skipped} already in the vault.` : ''}`)
        setToast('Import complete')
      }
    } catch { setImportStatus('Import failed: unsupported or corrupted file.') }
    input.value = ''
  }

  const exportVault = async () => {
    if (!session || !(await confirmUser())) return
    try {
      const { backup, missing } = await addAttachments(makeBackup(await session.verifiedBlob()), attachmentsOf(session.items), loadFile)
      if (missing.length && !window.confirm(`${missing.length} attached file(s) are missing or damaged and will not be in this backup: ${missing.join(', ')}. Continue?`)) return
      saveAs(JSON.stringify(backup, null, 2), `vault-encrypted-backup-${backup.exportedAt}.json`, 'application/json')
      const now = new Date().toISOString()
      localStorage.setItem(LAST_BACKUP_KEY, now)
      setLastBackup(now)
      setToast('Encrypted backup downloaded')
    } catch { setImportStatus('Export failed: the stored vault could not be verified.') }
  }

  const finishRestore = async (backup: BackupFile, payload: VaultPayload) => {
    if (!Array.isArray(payload.items)) throw new Error('Invalid backup file format.')
    const restored = readItems(payload)
    const replaced = countReplaced(items, restored)
    if (replaced && !window.confirm(`${replaced} existing entries differ from this backup and will be replaced by the backup's version. Continue?`)) return
    const { files, missing } = await readAttachments(backup, attachmentsOf(restored))
    await saveFiles(files)
    await save((current) => mergeRestoredItems(current, restored))
    const onDevice = await Promise.all(missing.map((m) => loadFile(m.id)))
    const lost = onDevice.filter((data) => !data).length
    setImportStatus(`Restored ${restored.length} entries.${files.length ? ` Restored ${files.length} files.` : ''}${lost ? ` ${lost} attached files are not in this backup.` : ''}`)
    setToast('Restore complete')
  }

  // Opens the backup and every file in it, and changes nothing.
  const finishCheck = async (backup: BackupFile, payload: VaultPayload) => {
    if (!Array.isArray(payload.items)) throw new Error('Invalid backup file format.')
    const inside = readItems(payload)
    const { files, missing } = await readAttachments(backup, attachmentsOf(inside))
    const { missing: absent, different } = compareBackup(inside, items)
    setImportStatus([
      `This backup from ${backup.exportedAt} opens and holds ${inside.length} entries${files.length ? ` and ${files.length} files` : ''}.`,
      missing.length ? `${missing.length} files are missing or damaged in it.` : '',
      absent || different
        ? `Compared with this vault, ${absent} entries are missing and ${different} differ. Export a new one to cover them.`
        : 'It covers everything in this vault.',
    ].filter(Boolean).join(' '))
  }

  const handleBackupFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    const purpose = backupPurpose.current
    if (!file || !session) return
    try {
      const backup = parseBackup(await file.text())
      const payload = await session.decrypt(backup.vaultBlob).catch(() => null)
      if (payload) await (purpose === 'restore' ? finishRestore : finishCheck)(backup, payload)
      else {
        setOpenBackup({ purpose, filename: file.name, backup })
        setModalMode('backup-password')
      }
    } catch (error) { setImportStatus(`${purpose === 'restore' ? 'Restore' : 'Check'} failed: ${messageOf(error, 'invalid or corrupted backup file.')}`) }
    input.value = ''
  }

  const openWithPassword = async (password: string): Promise<string | null> => {
    if (!openBackup) return null
    const payload = await decryptVault(password, openBackup.backup.vaultBlob).catch(() => null)
    if (!payload) return 'Wrong password, or the backup is damaged.'
    try { await (openBackup.purpose === 'restore' ? finishRestore : finishCheck)(openBackup.backup, payload) }
    catch (error) { return messageOf(error, 'Could not use this backup.') }
    closeModal()
    return null
  }

  const pickBackup = (purpose: OpenBackup['purpose']) => {
    backupPurpose.current = purpose
    backupFileRef.current?.click()
  }

  // ── Passkey and master password ──

  const handleRegisterBiometric = async () => {
    if (!session || !(await confirmUser())) return
    const replacing = webauthnAvailable
    const result = await session.wrapPassword((password) => registerPasskey(`Password Vault ${new Date().toISOString().slice(0, 10)}`, password))
      .catch(() => ({ problem: 'canceled' as const }))
    if ('ok' in result) { setWebauthnAvailable(true); setToast(replacing ? 'Passkey replaced' : 'Biometric registered'); return }
    setImportStatus(`${replacing ? 'The passkey was not replaced. The existing one is unchanged. ' : 'Biometric unlock was not set up. '}${result.problem === 'no-key'
      ? 'This phone or browser did not return the key the vault needs (PRF), so the new passkey is not used.'
      : passkeyMessage(result)}`)
  }

  const handleChangePassword = async (currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> => {
    if (!session?.verify(currentPassword)) return { success: false, error: 'Current password is incorrect.' }
    if (syncConfig) {
      // Changing it while the cloud holds unseen changes would lock this device out
      // of them. A mismatch is fine: this may be the change that fixes it.
      const status = await runSync(session, syncConfig)
      if (status === 'error' || status === 'signed-out' || status === 'newer-version' || status === 'stronger-cloud') {
        return { success: false, error: 'Sync must work first, so that your devices stay together. Fix the connection or disconnect sync, then try again.' }
      }
    }
    try { await session.reencrypt(newPassword) }
    catch (error) { return { success: false, error: messageOf(error, 'Could not change the password. Nothing was changed.') } }
    // The passkey wraps the old password, so it can no longer open this vault.
    localStorage.removeItem(WEBAUTHN_KEY)
    setWebauthnAvailable(false)
    lastAuth.current = Date.now()
    if (syncConfig) void runSync(session, syncConfig)
    closeModal()
    setToast('Master password changed')
    return { success: true }
  }

  const strengthen = async (): Promise<string | null> => {
    if (!ALLOW_STRENGTHEN) return 'This is not available yet. Nothing was changed.'
    if (!session || !(await confirmUser())) return 'Confirm your sign-in to continue. Nothing was changed.'
    try { await session.strengthen() }
    catch (error) { return messageOf(error, 'Could not re-encrypt. Nothing was changed.') }
    closeModal()
    setToast('Encryption strengthened')
    if (syncConfig) void runSync(session, syncConfig)
    return null
  }

  // ── Safety copies ──

  const saveCopy = async (copy: SafetyCopy) => {
    const blob = localStorage.getItem(copy.key)
    if (!blob || !(await confirmUser())) return
    saveAs(JSON.stringify(makeBackup(blob), null, 2), `vault-safety-copy-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')
  }

  const deleteCopy = async (copy: SafetyCopy) => {
    if (!(await confirmUser())) return
    if (!window.confirm(`Delete “${copy.label}”? Your vault is not affected.`)) return
    localStorage.removeItem(copy.key)
    setCopies(storedCopies())
  }

  // ── Install PWA ──

  const installApp = async () => {
    if (!installPrompt) return
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  // ── Effects ──

  useEffect(() => {
    if (!toast) return
    const timeout = window.setTimeout(() => setToast(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [toast])

  // Another tab saved: show its changes here too.
  useEffect(() => {
    if (!session) return
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      session.reload().then(
        () => { if (!session.closed) setItems(session.items) },
        (error) => { if (!session.closed) setImportStatus(messageOf(error, 'This vault changed in another tab.')) },
      )
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [session])

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  }, [])

  // ── Derived State ──

  const health = useMemo(() => vaultHealth(items), [items])
  const filteredItems = useMemo(() => {
    const flagged = selectedCategory.startsWith('health:') ? health[selectedCategory.slice(7) as HealthCheck] : null
    return flagged
      ? filterItems(items.filter((i) => flagged.has(i.id)), query, 'all', sortOrder)
      : filterItems(items, query, selectedCategory, sortOrder)
  }, [items, health, query, selectedCategory, sortOrder])
  const counts = useMemo(() => countBy(items), [items])
  const filters = [
    { id: 'favorites', label: 'Favorites', count: counts.favorites },
    ...HEALTH_CHECKS.map((h) => ({ id: `health:${h.id}`, label: h.label, count: health[h.id].size })).filter((f) => f.id === selectedCategory),
    ...ENTRY_TYPES.map((t) => ({ id: `type:${t.id}`, label: t.plural, count: counts.types[t.id] ?? 0 })),
    ...Object.keys(counts.tags).sort((a, b) => a.localeCompare(b)).map((tag) => ({ id: `tag:${tag}`, label: `# ${tag}`, count: counts.tags[tag] })),
  ].filter((f) => f.count > 0 || f.id === selectedCategory)
  const reusedBy = useMemo(() => selectedItem
    ? [...new Set(reuseGroups(items).filter((g) => g.some((i) => i.id === selectedItem.id)).flat()
      .filter((i) => i.id !== selectedItem.id).map((i) => i.title))]
    : [], [items, selectedItem])
  const newForm = {
    ...toFormData(undefined, draftType),
    password: draftPassword,
  }
  const renderItem = (item: VaultItem) => (
    <ItemCard key={item.id} item={item} onOpen={openItemDetail} onCopy={copyText} onToggleFavorite={toggleFavorite} />
  )

  // ── Render ──

  return (
    <div className="app-shell">
      <div role="status" className="toast-region">{toast && <p className="toast">{toast}</p>}</div>

      {isLocked ? (
        <LockScreen
          hasVault={hasVault}
          webauthnAvailable={webauthnAvailable}
          onCreateVault={handleCreateVault}
          onUnlock={async (password) => { await unlockWith(password) }}
          onUnlockBiometric={handleUnlockBiometric}
          error={unlockError}
        />
      ) : (
        <div className="vault-layout">
          <Sidebar
            view={view}
            filter={selectedCategory}
            filters={filters}
            counts={counts}
            itemCount={items.length}
            onView={showView}
            onFilter={showFilter}
            onLock={lockNow}
            onInstall={installPrompt && installApp}
          />
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleExcelImport} className="hidden" aria-label="Spreadsheet to import" />
          <input ref={backupFileRef} type="file" accept=".json" onChange={handleBackupFile} className="hidden" aria-label="Backup file" />

          <main className="main-panel">
            {view === 'items' && (
              <TopBar query={query} onQueryChange={setQuery} sortOrder={sortOrder} onSortChange={setSortOrder}
                onAdd={() => openAddForm(selectedCategory.startsWith('type:') ? selectedCategory.slice(5) : undefined)} />
            )}
            <div className="main-content">
              {syncMessage && <p className="notice" role="alert">{syncMessage}</p>}
              {importStatus && (
                <p className="import-status" role="status">
                  {importStatus} <button type="button" className="link" onClick={() => setImportStatus('')}>Dismiss</button>
                </p>
              )}

              {view === 'dashboard' && (
                <Dashboard items={items} health={health} lastBackup={lastBackup} renderItem={renderItem}
                  onFilter={showFilter} onAdd={openAddForm} onBackup={exportVault} />
              )}

              {view === 'items' && (
                <>
                  <h2 className="visually-hidden">Entries</h2>
                  <FilterChips filters={filters} filter={selectedCategory} onFilter={setSelectedCategory} />
                  <p className="entry-count" role="status">
                    {filteredItems.length !== items.length
                      ? `${filteredItems.length} of ${items.length} entries`
                      : `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`}
                  </p>
                  <div className="item-list">
                    {filteredItems.length === 0
                      ? <p className="empty">{items.length ? 'No matching entries.' : <>No entries yet. Click <strong>+ Add</strong> to get started.</>}</p>
                      : filteredItems.map(renderItem)}
                  </div>
                </>
              )}

              {view === 'bitlocker' && (
                <BitLockerPage items={items} confirmUser={confirmUser} onCopy={copyText} onOpen={openItemDetail} onAdd={() => openAddForm('bitlocker')} />
              )}

              {view === 'generator' && (
                <div className="page page--narrow">
                  <h2>Generator</h2>
                  <Generator useLabel="Save as new entry" onUse={saveGenerated} onCopy={(value) => copyText(value, 'Value')} />
                </div>
              )}

              {view === 'settings' && (
                <SettingsPage
                  lockMinutes={lockMinutes}
                  onLockMinutes={changeLockMinutes}
                  passkey={webauthnAvailable}
                  onRegisterPasskey={handleRegisterBiometric}
                  onChangePassword={() => setModalMode('change-password')}
                  iterations={session.iterations}
                  onStrengthen={() => setModalMode('strengthen')}
                  lastBackup={lastBackup}
                  onExport={exportVault}
                  onCheckBackup={() => pickBackup('check')}
                  onRestore={() => pickBackup('restore')}
                  onRecoveryExport={() => setModalMode('recovery-export')}
                  onImport={() => fileInputRef.current?.click()}
                  copies={copies}
                  onSaveCopy={saveCopy}
                  onDeleteCopy={deleteCopy}
                  syncConfig={syncConfig}
                  syncStatus={syncStatus}
                  syncOpen={syncOpen}
                  syncPanel={<SyncPanel onSubmit={handleSyncSubmit} onCancel={() => { setSyncOpen(false); setSyncError('') }} error={syncError} />}
                  onSyncOpen={() => setSyncOpen(true)}
                  onSyncNow={() => { if (syncConfig) void runSync(session, syncConfig) }}
                  onSyncDisconnect={disconnectSync}
                  theme={theme}
                  onToggleTheme={toggleTheme}
                />
              )}
            </div>
          </main>
        </div>
      )}

      {/* Modal */}
      {modalMode !== null && (
        <Modal key={modalMode} label={MODAL_LABELS[modalMode]} onClose={closeModal} closeOnBackdrop={modalMode === 'view'}>
          {modalMode === 'view' && selectedItem && (
            <ItemDetail
              item={selectedItem}
              reusedBy={reusedBy}
              onEdit={startEditEntry}
              onDelete={deleteEntry}
              onCopy={copyText}
              onDownload={downloadAttachment}
              confirmUser={confirmUser}
            />
          )}
          {(modalMode === 'add' || modalMode === 'edit') && (
            <EntryForm
              mode={modalMode}
              initialData={modalMode === 'edit' && selectedItem ? toFormData(selectedItem) : newForm}
              knownTags={Object.keys(counts.tags)}
              items={items}
              editingId={editingId}
              onSave={handleSaveEntry}
              onCancel={closeModal}
            />
          )}
          {modalMode === 'recovery-export' && !isLocked && webauthnAvailable && (
            <RecoveryExportForm attachments={attachmentsOf(items)} onCancel={closeModal} />
          )}
          {modalMode === 'backup-password' && openBackup && (
            <BackupPasswordForm purpose={openBackup.purpose} filename={openBackup.filename} onSubmit={openWithPassword} onCancel={closeModal} />
          )}
          {modalMode === 'strengthen' && ALLOW_STRENGTHEN && (
            <StrengthenForm lastBackup={lastBackup} synced={syncConfig !== null} onExport={exportVault} onConfirm={strengthen} onCancel={closeModal} />
          )}
          {modalMode === 'change-password' && (
            <ChangePasswordForm
              onSubmit={handleChangePassword}
              onCancel={closeModal}
            />
          )}
        </Modal>
      )}

      {session && reauth && (
        <Modal label="Confirm it’s you" onClose={() => reauth.done(false)}>
          <ReauthForm passkey={webauthnAvailable} verify={(password) => session.verify(password)} onDone={reauth.done} />
        </Modal>
      )}
    </div>
  )
}

export default App

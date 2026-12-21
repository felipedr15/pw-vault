import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import './App.css'

import type { AttachmentMeta, BeforeInstallPromptEvent, EntryFormData, ModalMode, PreparedAttachment, SortOrder, SyncConfig, VaultItem, VaultPayload } from './types'
import { PRE_UPGRADE_KEY, STORAGE_KEY, SYNC_KEY, WEBAUTHN_KEY, isPhone } from './lib/constants'
import { decryptVault, encryptVault } from './lib/crypto'
import { isWebAuthnAvailable, registerWebAuthn, unlockMasterPasswordWithWebAuthn } from './lib/webauthn'
import { copyToClipboard, lazyLoadXLSX, saveAs } from './lib/utils'
import { countReplaced, mergeRestoredItems } from './lib/restore'
import { VAULT_SCHEMA, applyForm, normalizeItem, toFormData } from './lib/entryTypes'
import { countBy, filterItems } from './lib/filter'
import { reuseGroups } from './lib/reuse'
import { itemsFromGrid, mergeImportedItems } from './lib/importRows'
import { attachmentsOf, decryptAttachment } from './lib/attachments'
import { deleteFiles, loadFile, saveFiles } from './lib/attachmentStore'
import { addAttachments, makeBackup, parseBackup, readAttachments } from './lib/backup'
import { useTheme } from './hooks/useTheme'
import { useAutoLock } from './hooks/useAutoLock'

import { LockScreen } from './components/LockScreen'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { ItemCard } from './components/ItemCard'
import { ItemDetail } from './components/ItemDetail'
import { EntryForm } from './components/EntryForm'
import { SyncPanel } from './components/SyncPanel'
import { Modal } from './components/Modal'
import { ChangePasswordForm } from './components/ChangePasswordForm'
import { Generator } from './components/Generator'
import { RecoveryExportForm } from './components/RecoveryExportForm'

const readItems = (payload: VaultPayload) => (payload.items ?? []).map(normalizeItem)

function App() {
  const [masterPassword, setMasterPassword] = useState('')
  const [unlockError, setUnlockError] = useState('')
  const [isLocked, setIsLocked] = useState(true)
  const [items, setItems] = useState<VaultItem[]>([])
  // Top-level vault properties this version does not know, kept for the next save.
  const [envelope, setEnvelope] = useState<Partial<VaultPayload>>({})
  const [query, setQuery] = useState('')
  const [lockMinutes, setLockMinutes] = useState(isPhone ? 3 : 15)
  const [toast, setToast] = useState('')
  const [importStatus, setImportStatus] = useState('')
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [webauthnAvailable, setWebauthnAvailable] = useState(isWebAuthnAvailable)
  const [sortOrder, setSortOrder] = useState<SortOrder>('alpha')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [selectedItem, setSelectedItem] = useState<VaultItem | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftPassword, setDraftPassword] = useState('')
  const [syncConfig, setSyncConfig] = useState<SyncConfig | null>(() => {
    try {
      const stored = localStorage.getItem(SYNC_KEY)
      return stored ? (JSON.parse(stored) as SyncConfig) : null
    } catch { return null }
  })
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'error'>('idle')
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncError, setSyncError] = useState('')
  const syncConfigRef = useRef<SyncConfig | null>(null)
  syncConfigRef.current = syncConfig
  const fileInputRef = useRef<HTMLInputElement>(null)
  const backupFileRef = useRef<HTMLInputElement>(null)
  const [hasVault, setHasVault] = useState(() => Boolean(localStorage.getItem(STORAGE_KEY)))

  const { theme, toggleTheme } = useTheme()

  // ── Lock & Unlock ──

  const lockNow = useCallback(() => {
    setIsLocked(true)
    setMasterPassword('')
    setItems([])
    setEnvelope({})
    setEditingId(null)
    setDraftPassword('')
    setQuery('')
    setImportStatus('')
    setSyncStatus('idle')
    setModalMode(null)
    setSelectedItem(null)
    setSelectedCategory('all')
  }, [])

  useAutoLock(isLocked, lockMinutes, lockNow)

  const requestLock = useCallback(() => {
    lockNow()
  }, [lockNow])

  // ── Sync Logic ──

  const syncPush = useCallback(async (config: SyncConfig) => {
    const blob = localStorage.getItem(STORAGE_KEY)
    if (!blob) return
    setSyncStatus('syncing')
    try {
      const res = await fetch(`${config.workerUrl}/api/vault`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ blob }),
      })
      setSyncStatus(res.ok ? 'synced' : 'error')
    } catch { setSyncStatus('error') }
  }, [])

  const syncPushRef = useRef(syncPush)
  syncPushRef.current = syncPush

  const syncMergeAndApply = useCallback(async (
    config: SyncConfig,
    password: string,
    localItems: VaultItem[],
  ): Promise<VaultItem[]> => {
    setSyncStatus('syncing')
    try {
      const res = await fetch(`${config.workerUrl}/api/vault`, {
        headers: { Authorization: `Bearer ${config.token}` },
      })
      if (!res.ok) { setSyncStatus('error'); return localItems }
      const { blob: serverBlob } = (await res.json()) as { blob: string | null }
      if (!serverBlob) { await syncPush(config); return localItems }
      const serverPayload = await decryptVault(password, serverBlob)
      const serverItems = readItems(serverPayload)
      const byId = new Map(localItems.map((i) => [i.id, i]))
      let changed = false
      for (const si of serverItems) {
        const local = byId.get(si.id)
        if (!local || new Date(si.updatedAt) > new Date(local.updatedAt)) {
          byId.set(si.id, si)
          changed = true
        }
      }
      const merged = Array.from(byId.values())
      if (changed) {
        const mergedBlob = await encryptVault(password, { items: merged })
        localStorage.setItem(STORAGE_KEY, mergedBlob)
        await syncPush(config)
      }
      setSyncStatus('synced')
      return merged
    } catch { setSyncStatus('error'); return localItems }
  }, [syncPush])

  const removeSyncConfig = useCallback(() => {
    localStorage.removeItem(SYNC_KEY)
    setSyncConfig(null)
    setSyncStatus('idle')
  }, [])

  const pullCloudVault = useCallback(async (config: SyncConfig, password: string): Promise<VaultItem[] | null> => {
    try {
      const res = await fetch(`${config.workerUrl}/api/vault`, {
        headers: { Authorization: `Bearer ${config.token}` },
      })
      if (!res.ok) return null
      const { blob: serverBlob } = (await res.json()) as { blob: string | null }
      if (!serverBlob) return null
      const payload = await decryptVault(password, serverBlob)
      const cloudItems = readItems(payload)
      // Store the cloud blob locally so the vault persists
      localStorage.setItem(STORAGE_KEY, serverBlob)
      setHasVault(true)
      return cloudItems
    } catch {
      return null
    }
  }, [])

  const handleSyncSubmit = async (url: string, username: string, password: string, isRegistering: boolean) => {
    setSyncError('')
    try {
      const endpoint = isRegistering ? '/api/register' : '/api/login'
      const res = await fetch(`${url}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      })
      const data = (await res.json()) as { token?: string; error?: string }
      if (!res.ok) { setSyncError(data.error ?? 'Connection failed'); return }
      const newConfig: SyncConfig = { workerUrl: url, token: data.token!, username }
      localStorage.setItem(SYNC_KEY, JSON.stringify(newConfig))
      setSyncConfig(newConfig)
      setSyncOpen(false)
      if (!isLocked && masterPassword) {
        const localBlob = localStorage.getItem(STORAGE_KEY)
        if (!localBlob || items.length === 0) {
          // No local vault — pull everything from the cloud
          setSyncStatus('syncing')
          const cloudItems = await pullCloudVault(newConfig, masterPassword)
          if (cloudItems && cloudItems.length > 0) {
            setItems(cloudItems)
            setSyncStatus('synced')
            setImportStatus(`Restored ${cloudItems.length} entries.`)
          } else {
            setSyncStatus(cloudItems === null ? 'error' : 'synced')
          }
        } else {
          const merged = await syncMergeAndApply(newConfig, masterPassword, items)
          setItems(merged)
        }
      }
      setToast(`Sync ${isRegistering ? 'enabled' : 'connected'}`)
    } catch {
      setSyncError('Could not reach the Worker URL. Double-check it and try again.')
    }
  }

  // ── Vault Operations ──

  const persistItems = useCallback(
    async (nextItems: VaultItem[]) => {
      if (typeof envelope.schema === 'number' && envelope.schema > VAULT_SCHEMA) {
        throw new Error('This vault was saved by a newer version of the app. Reload to update before editing.')
      }
      const next = { ...envelope, schema: VAULT_SCHEMA, items: nextItems }
      const blob = await encryptVault(masterPassword, next)
      // The first save in the new format keeps the encrypted original beside it.
      const original = localStorage.getItem(STORAGE_KEY)
      if (original && envelope.schema === undefined && items.length > 0 && !localStorage.getItem(PRE_UPGRADE_KEY)) {
        localStorage.setItem(PRE_UPGRADE_KEY, original)
      }
      localStorage.setItem(STORAGE_KEY, blob)
      setEnvelope(next)
      setItems(nextItems)
      const config = syncConfigRef.current
      if (config) syncPushRef.current(config)
    },
    [masterPassword, envelope, items.length],
  )

  const handleCreateVault = async (password: string) => {
    const blob = await encryptVault(password, { items: [] })
    localStorage.setItem(STORAGE_KEY, blob)
    setHasVault(true)
    setMasterPassword(password)
    setItems([])
    setEnvelope({})
    setIsLocked(false)
    setUnlockError('')
  }

  const handleUnlock = async (password: string) => {
    try {
      const blob = localStorage.getItem(STORAGE_KEY)
      // If no local vault but sync is configured, try pulling from cloud
      if (!blob) {
        const config = syncConfigRef.current
        if (config) {
          const cloudItems = await pullCloudVault(config, password)
          if (cloudItems) {
            setMasterPassword(password)
            setItems(cloudItems)
            setIsLocked(false)
            setUnlockError('')
            setSyncStatus('synced')
            setImportStatus(`Restored ${cloudItems.length} entries from cloud.`)
            return
          }
        }
        setUnlockError('Could not unlock vault.')
        return
      }
      const payload = await decryptVault(password, blob)
      const localItems = readItems(payload)
      setMasterPassword(password)
      setItems(localItems)
      setEnvelope(payload)
      setIsLocked(false)
      setUnlockError('')
      const config = syncConfigRef.current
      if (config) {
        syncMergeAndApply(config, password, localItems).then((merged) => {
          if (merged !== localItems) setItems(merged)
        })
      }
    } catch { setUnlockError('Could not unlock vault.') }
  }

  const handleUnlockBiometric = async () => {
    try {
      const unlockedPassword = await unlockMasterPasswordWithWebAuthn()
      if (!unlockedPassword) { setUnlockError('Biometric authentication failed.'); return }
      const blob = localStorage.getItem(STORAGE_KEY)
      // If no local vault but sync is configured, try pulling from cloud
      if (!blob) {
        const config = syncConfigRef.current
        if (config) {
          const cloudItems = await pullCloudVault(config, unlockedPassword)
          if (cloudItems) {
            setMasterPassword(unlockedPassword)
            setItems(cloudItems)
            setIsLocked(false)
            setUnlockError('')
            setSyncStatus('synced')
            setToast('Unlocked with biometric — restored from cloud')
            return
          }
        }
        setUnlockError('Could not unlock vault.')
        return
      }
      const payload = await decryptVault(unlockedPassword, blob)
      const localItems = readItems(payload)
      setMasterPassword(unlockedPassword)
      setItems(localItems)
      setEnvelope(payload)
      setIsLocked(false)
      setUnlockError('')
      setToast('Unlocked with biometric')
      const config = syncConfigRef.current
      if (config) {
        syncMergeAndApply(config, unlockedPassword, localItems).then((merged) => {
          if (merged !== localItems) setItems(merged)
        })
      }
    } catch { setUnlockError('Biometric authentication failed.') }
  }

  // ── Entry CRUD ──

  const closeModal = useCallback(() => {
    setModalMode(null)
    setSelectedItem(null)
    setEditingId(null)
    setDraftPassword('')
  }, [])

  const handleSaveEntry = async (formData: EntryFormData, newFiles: PreparedAttachment[]) => {
    const existing = editingId ? items.find((item) => item.id === editingId) : undefined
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
      await persistItems(existing ? items.map((item) => (item.id === existing.id ? saved : item)) : [saved, ...items])
    } catch (error) {
      await deleteFiles(newFiles.map((f) => f.meta.id))
      throw error
    }
    const kept = new Set(formData.attachments.map((a) => a.id))
    await deleteFiles((existing?.attachments ?? []).filter((a) => !kept.has(a.id)).map((a) => a.id)).catch(() => {})
    closeModal()
    setToast(existing ? 'Entry updated' : 'Entry saved')
  }

  const deleteEntry = async (id: string, title: string) => {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return
    const removed = items.find((item) => item.id === id)
    try { await persistItems(items.filter((item) => item.id !== id)) }
    catch { setToast('Could not delete. Nothing was changed.'); return }
    await deleteFiles((removed?.attachments ?? []).map((a) => a.id)).catch(() => {})
    closeModal()
    setToast('Entry deleted')
  }

  const toggleFavorite = async (item: VaultItem) => {
    // Keeps the date the password last changed, because saving moves updatedAt.
    const next = {
      ...item, favorite: !item.favorite,
      passwordUpdatedAt: item.passwordUpdatedAt ?? item.updatedAt, updatedAt: new Date().toISOString(),
    }
    try { await persistItems(items.map((i) => (i.id === item.id ? next : i))) }
    catch { setToast('Could not save.') }
  }

  const downloadAttachment = async (file: AttachmentMeta) => {
    try {
      const data = await loadFile(file.id)
      if (!data) { setToast('This file is not on this device. Restore it from a backup.'); return }
      // Always a generic type, so a browser never opens the file in this site.
      saveAs(await decryptAttachment(file, data), file.name, 'application/octet-stream')
    } catch { setToast('This file is damaged and cannot be opened.') }
  }

  const openAddForm = () => {
    setEditingId(null)
    setModalMode('add')
  }

  const saveGenerated = (value: string) => {
    setDraftPassword(value)
    openAddForm()
  }

  const openItemDetail = (item: VaultItem) => {
    setSelectedItem(item)
    setModalMode('view')
  }

  const startEditEntry = (item: VaultItem) => {
    setSelectedItem(item)
    setEditingId(item.id)
    setModalMode('edit')
  }

  // ── Clipboard ──

  const copyText = async (value: string, label = 'Copied') => {
    const success = await copyToClipboard(value)
    if (success) {
      setToast(`${label} — clears in 30s`)
    } else {
      window.alert('Clipboard access failed. Use a secure HTTPS context.')
    }
  }

  // ── Import / Export ──

  const handleExcelImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const { read, utils } = await lazyLoadXLSX()
      const buffer = await file.arrayBuffer()
      const workbook = read(buffer)
      const importedAllSheets = workbook.SheetNames.flatMap((name) =>
        itemsFromGrid(utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: '' })))
      if (importedAllSheets.length === 0) {
        setImportStatus('No rows with password data were found. Check that a sheet has Password and Username columns.')
        return
      }
      const merged = mergeImportedItems(items, importedAllSheets)
      await persistItems(merged.items)
      setImportStatus(`Imported ${merged.added} entries from ${file.name}.${merged.skipped ? ` Skipped ${merged.skipped} already in the vault.` : ''}`)
      setToast('Import complete')
    } catch { setImportStatus('Import failed: unsupported or corrupted file.') }
    finally { event.target.value = '' }
  }

  const exportVault = async () => {
    const vaultBlob = localStorage.getItem(STORAGE_KEY)
    if (!vaultBlob) { setImportStatus('No vault data found to export.'); return }
    const { backup, missing } = await addAttachments(makeBackup(vaultBlob), attachmentsOf(items), loadFile)
    if (missing.length && !window.confirm(`${missing.length} attached file(s) are missing or damaged and will not be in this backup: ${missing.join(', ')}. Continue?`)) return
    saveAs(JSON.stringify(backup, null, 2), `vault-encrypted-backup-${backup.exportedAt}.json`, 'application/json')
    setToast('Encrypted backup downloaded')
  }

  const handleVaultImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      const backup = parseBackup(await file.text())
      const payload = await decryptVault(masterPassword, backup.vaultBlob)
      if (!Array.isArray(payload.items)) { setImportStatus('Invalid backup file format.'); return }
      const restoredItems = readItems(payload)
      const replaced = countReplaced(items, restoredItems)
      if (replaced && !window.confirm(`${replaced} existing entries differ from this backup and will be replaced by the backup's version. Continue?`)) return
      const { files, missing } = await readAttachments(backup, attachmentsOf(restoredItems))
      await saveFiles(files)
      await persistItems(mergeRestoredItems(items, restoredItems))
      const onDevice = await Promise.all(missing.map((m) => loadFile(m.id)))
      const lost = onDevice.filter((data) => !data).length
      setImportStatus(`Restored ${restoredItems.length} entries.${files.length ? ` Restored ${files.length} files.` : ''}${lost ? ` ${lost} attached files are not in this backup.` : ''}`)
      setToast('Restore complete')
    } catch { setImportStatus('Restore failed: invalid, corrupted, or wrong-password backup file.') }
    finally { event.target.value = '' }
  }

  // ── Biometric ──

  const handleRegisterBiometric = async () => {
    try {
      const success = await registerWebAuthn('Password Vault User', masterPassword)
      if (success) { setWebauthnAvailable(true); setToast('Biometric registered') }
      else setToast('Biometric unlock requires a browser and device that support passkey PRF.')
    } catch { setToast('Biometric registration failed.') }
  }

  // ── Change Master Password ──

  const handleChangePassword = async (currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> => {
    try {
      // Verify current password by attempting decryption
      const blob = localStorage.getItem(STORAGE_KEY)
      if (!blob) return { success: false, error: 'No vault found.' }
      const payload = await decryptVault(currentPassword, blob)

      // Re-encrypt with new password
      const newBlob = await encryptVault(newPassword, payload)
      localStorage.setItem(STORAGE_KEY, newBlob)

      // Update in-memory master password
      setMasterPassword(newPassword)

      // Invalidate biometric credential (user must re-register with new password)
      localStorage.removeItem(WEBAUTHN_KEY)
      setWebauthnAvailable(false)

      // Push re-encrypted vault to sync if configured
      const config = syncConfigRef.current
      if (config) {
        syncPushRef.current(config)
      }

      closeModal()
      setToast('Master password changed')
      return { success: true }
    } catch {
      return { success: false, error: 'Current password is incorrect.' }
    }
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
    const timeout = window.setTimeout(() => setToast(''), 1500)
    return () => window.clearTimeout(timeout)
  }, [toast])

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && modalMode !== null) closeModal()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalMode, closeModal])

  // ── Derived State ──

  const filteredItems = useMemo(
    () => filterItems(items, query, selectedCategory, sortOrder),
    [items, query, selectedCategory, sortOrder],
  )
  const counts = useMemo(() => countBy(items), [items])
  const reusedBy = useMemo(() => selectedItem
    ? [...new Set(reuseGroups(items).filter((g) => g.some((i) => i.id === selectedItem.id)).flat()
      .filter((i) => i.id !== selectedItem.id).map((i) => i.title))]
    : [], [items, selectedItem])
  const newForm = {
    ...toFormData(undefined, !draftPassword && selectedCategory.startsWith('type:') ? selectedCategory.slice(5) : undefined),
    password: draftPassword,
  }

  // ── Render ──

  return (
    <div className="app-shell">
      {toast && <p className="toast">{toast}</p>}

      {isLocked ? (
        <LockScreen
          hasVault={hasVault}
          webauthnAvailable={webauthnAvailable}
          onCreateVault={handleCreateVault}
          onUnlock={handleUnlock}
          onUnlockBiometric={handleUnlockBiometric}
          error={unlockError}
        />
      ) : (
        <div className="vault-layout">
          <Sidebar
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            counts={counts}
            itemCount={items.length}
            syncConfig={syncConfig}
            syncStatus={syncStatus}
            onSyncPush={() => syncConfig && syncPushRef.current(syncConfig)}
            onSyncDisconnect={removeSyncConfig}
            onSyncOpen={() => setSyncOpen((v) => !v)}
            syncOpen={syncOpen}
            webauthnAvailable={webauthnAvailable}
            onRegisterBiometric={handleRegisterBiometric}
            onExcelImport={() => fileInputRef.current?.click()}
            onExport={exportVault}
            onRecoveryExport={() => setModalMode('recovery-export')}
            onRestore={() => backupFileRef.current?.click()}
            onLock={requestLock}
            onChangePassword={() => setModalMode('change-password')}
            theme={theme}
            toggleTheme={toggleTheme}
            installPrompt={installPrompt}
            onInstall={installApp}
            fileInputRef={fileInputRef}
            backupFileRef={backupFileRef}
            onExcelFileChange={handleExcelImport}
            onBackupFileChange={handleVaultImport}
          />

          <div className="main-panel">
            <TopBar
              query={query}
              onQueryChange={setQuery}
              sortOrder={sortOrder}
              onSortChange={setSortOrder}
              lockMinutes={lockMinutes}
              onLockMinutesChange={setLockMinutes}
              onAdd={openAddForm}
              onGenerate={() => setModalMode('generator')}
            />

            <div className="main-content">
              {importStatus && <p className="import-status">{importStatus}</p>}

              <p className="entry-count">
                {filteredItems.length !== items.length
                  ? `${filteredItems.length} of ${items.length} entries`
                  : `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`}
              </p>

              {syncOpen && (
                <SyncPanel
                  onSubmit={handleSyncSubmit}
                  onCancel={() => { setSyncOpen(false); setSyncError('') }}
                  error={syncError}
                />
              )}

              <div className="item-list">
                {filteredItems.length === 0 ? (
                  <p className="empty">{items.length ? 'No matching entries.' : <>No entries yet. Click <strong>+ Add</strong> to get started.</>}</p>
                ) : (
                  filteredItems.map((item) => (
                    <ItemCard
                      key={item.id}
                      item={item}
                      onOpen={openItemDetail}
                      onCopy={(value, label) => copyText(value, `${label} copied`)}
                      onToggleFavorite={toggleFavorite}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal */}
      {modalMode !== null && (
        <Modal onClose={closeModal}>
          {modalMode === 'view' && selectedItem && (
            <ItemDetail
              item={selectedItem}
              reusedBy={reusedBy}
              onEdit={startEditEntry}
              onDelete={deleteEntry}
              onCopy={(value, label) => copyText(value, `${label} copied`)}
              onDownload={downloadAttachment}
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
          {modalMode === 'generator' && !isLocked && (
            <>
              <h2>Generator</h2>
              <Generator useLabel="Save as new entry" onUse={saveGenerated} onCopy={(value) => copyText(value, 'Copied')} />
            </>
          )}
          {modalMode === 'recovery-export' && !isLocked && webauthnAvailable && (
            <RecoveryExportForm attachments={attachmentsOf(items)} onCancel={closeModal} />
          )}
          {modalMode === 'change-password' && (
            <ChangePasswordForm
              onSubmit={handleChangePassword}
              onCancel={closeModal}
            />
          )}
        </Modal>
      )}
    </div>
  )
}

export default App

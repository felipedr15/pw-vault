import { useState } from 'react'
import type { ChangeEvent } from 'react'
import type { BeforeInstallPromptEvent, SyncConfig } from '../types'
import type { Theme } from '../hooks/useTheme'
import { ENTRY_TYPES } from '../lib/entryTypes'
import type { countBy } from '../lib/filter'

type SidebarProps = {
  selectedCategory: string
  onSelectCategory: (category: string) => void
  counts: ReturnType<typeof countBy>
  itemCount: number
  syncConfig: SyncConfig | null
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error'
  syncMessage: string
  onSyncPush: () => void
  onSyncDisconnect: () => void
  onSyncOpen: () => void
  syncOpen: boolean
  webauthnAvailable: boolean
  onRegisterBiometric: () => void
  onExcelImport: () => void
  onExport: () => void
  onRecoveryExport: () => void
  onRestore: () => void
  onCheckBackup: () => void
  onLock: () => void
  onChangePassword: () => void
  theme: Theme
  toggleTheme: () => void
  installPrompt: BeforeInstallPromptEvent | null
  onInstall: () => void
  fileInputRef: React.RefObject<HTMLInputElement | null>
  backupFileRef: React.RefObject<HTMLInputElement | null>
  onExcelFileChange: (e: ChangeEvent<HTMLInputElement>) => void
  onBackupFileChange: (e: ChangeEvent<HTMLInputElement>) => void
}

export function Sidebar({
  selectedCategory,
  onSelectCategory,
  counts,
  itemCount,
  syncConfig,
  syncStatus,
  syncMessage,
  onSyncPush,
  onSyncDisconnect,
  onSyncOpen,
  syncOpen,
  webauthnAvailable,
  onRegisterBiometric,
  onExcelImport,
  onExport,
  onRecoveryExport,
  onRestore,
  onCheckBackup,
  onLock,
  onChangePassword,
  theme,
  toggleTheme,
  installPrompt,
  onInstall,
  fileInputRef,
  backupFileRef,
  onExcelFileChange,
  onBackupFileChange,
}: SidebarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const filters = [
    { id: 'favorites', label: 'Favorites', count: counts.favorites },
    ...ENTRY_TYPES.map((t) => ({ id: `type:${t.id}`, label: t.plural, count: counts.types[t.id] ?? 0 })),
    ...Object.keys(counts.tags).sort((a, b) => a.localeCompare(b))
      .map((tag) => ({ id: `tag:${tag}`, label: `# ${tag}`, count: counts.tags[tag] })),
  ].filter((f) => f.count > 0 || f.id === selectedCategory)

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <h1>Password Vault</h1>
        {installPrompt && (
          <button type="button" className="secondary small" onClick={onInstall}>Install</button>
        )}
        <button
          type="button"
          className="settings-gear"
          onClick={() => setSettingsOpen((v) => !v)}
          aria-label="Toggle settings"
          aria-expanded={settingsOpen}
        >
          ⚙️
        </button>
      </div>

      <nav className="sidebar-nav">
        <button
          type="button"
          className={`nav-item ${selectedCategory === 'all' ? 'active' : ''}`}
          onClick={() => onSelectCategory('all')}
        >
          <span>All Items</span>
          <span className="nav-count">{itemCount}</span>
        </button>
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`nav-item ${selectedCategory === f.id ? 'active' : ''}`}
            onClick={() => onSelectCategory(f.id)}
          >
            <span>{f.label}</span>
            <span className="nav-count">{f.count}</span>
          </button>
        ))}
      </nav>

      <div className={`sidebar-footer ${settingsOpen ? 'settings-visible' : ''}`}>
        <div className="sync-bar">
          {syncConfig ? (
            <div className="sync-info">
              <span className={`sync-dot sync-dot--${syncStatus}`} />
              <span className="sync-user">{syncConfig.username}</span>
              <button type="button" className="secondary small" onClick={onSyncPush}>Sync</button>
              <button type="button" className="secondary small danger-text" onClick={onSyncDisconnect}>Disconnect</button>
            </div>
          ) : (
            <button type="button" className="secondary small full-width" onClick={onSyncOpen}>
              {syncOpen ? 'Cancel Sync Setup' : 'Enable Cloud Sync'}
            </button>
          )}
        </div>
        {syncMessage && <p className="hint hint--warn" role="alert">{syncMessage}</p>}
        <div className="sidebar-actions">
          {!webauthnAvailable && (
            <button type="button" className="secondary small" onClick={onRegisterBiometric}>Set up Biometric</button>
          )}
          <button type="button" className="secondary small" onClick={onExcelImport}>Import Excel</button>
          <button type="button" className="secondary small" onClick={onExport}>Export</button>
          {webauthnAvailable && (
            <button type="button" className="secondary small" onClick={onRecoveryExport}>Recovery Export</button>
          )}
          <button type="button" className="secondary small" onClick={onRestore}>Restore</button>
          <button type="button" className="secondary small" onClick={onCheckBackup}>Check a backup</button>
          <button type="button" className="secondary small" onClick={onChangePassword}>Change Password</button>
          <button type="button" className="secondary small" onClick={onLock}>Lock now</button>
          <button type="button" className="theme-toggle" onClick={toggleTheme}>
            <span className="theme-toggle-icon">{theme === 'dark' ? '☀️' : '🌙'}</span>
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={onExcelFileChange} className="hidden" />
      <input ref={backupFileRef} type="file" accept=".json" onChange={onBackupFileChange} className="hidden" />
    </aside>
  )
}

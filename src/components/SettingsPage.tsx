import type { ReactNode } from 'react'
import type { SyncConfig } from '../types'
import type { Theme } from '../hooks/useTheme'
import { STRONG_ITERATIONS } from '../lib/crypto'
import { ALLOW_STRENGTHEN } from '../lib/constants'

export type SafetyCopy = { key: string; label: string }

type SettingsPageProps = {
  lockMinutes: number
  onLockMinutes: (minutes: number) => void
  passkey: boolean
  onRegisterPasskey: () => void
  onChangePassword: () => void
  iterations: number
  onStrengthen: () => void
  lastBackup: string | null
  onExport: () => void
  onCheckBackup: () => void
  onRestore: () => void
  onRecoveryExport: () => void
  onImport: () => void
  copies: SafetyCopy[]
  onSaveCopy: (copy: SafetyCopy) => void
  onDeleteCopy: (copy: SafetyCopy) => void
  syncConfig: SyncConfig | null
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error'
  syncOpen: boolean
  syncPanel: ReactNode
  onSyncOpen: () => void
  onSyncNow: () => void
  onSyncDisconnect: () => void
  theme: Theme
  onToggleTheme: () => void
}

const SYNC_LABELS = { idle: 'Not synced yet', syncing: 'Syncing…', synced: 'Up to date', error: 'Needs attention' }

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="card settings-section"><h3>{title}</h3>{children}</section>
}

export function SettingsPage(p: SettingsPageProps) {
  const strong = p.iterations >= STRONG_ITERATIONS

  return (
    <div className="page">
      <h2>Security and settings</h2>
      <div className="settings-grid">
        <Section title="Unlocking">
          <label>
            Lock after inactivity
            <select value={p.lockMinutes} onChange={(e) => p.onLockMinutes(Number(e.target.value))}>
              {[1, 3, 5, 15, 30].map((m) => <option key={m} value={m}>{m} min</option>)}
            </select>
          </label>
          <p>{p.passkey ? 'Passkey unlock is set up on this device. If it stops working, replace it here after unlocking with your master password.' : 'Passkey unlock is not set up on this device.'}</p>
          <div className="inline">
            <button type="button" className="secondary" onClick={p.onRegisterPasskey}>{p.passkey ? 'Replace passkey' : 'Set up Biometric'}</button>
            <button type="button" className="secondary" onClick={p.onChangePassword}>Change Password</button>
          </div>
        </Section>

        <Section title="Encryption strength">
          <p>
            {strong
              ? `Strong: ${p.iterations.toLocaleString()} key derivation rounds.`
              : `Standard: ${p.iterations.toLocaleString()} key derivation rounds. ${ALLOW_STRENGTHEN ? 'Raising this makes a stolen copy harder to guess, and unlocking slightly slower.' : 'A stronger setting will be offered in a later update.'}`}
          </p>
          {!strong && ALLOW_STRENGTHEN && (
            <button type="button" className="secondary" onClick={p.onStrengthen}>Strengthen encryption…</button>
          )}
        </Section>

        <Section title="Backups">
          <p>{p.lastBackup ? `Last backup from this device: ${new Date(p.lastBackup).toLocaleDateString()}.` : 'No backup made from this device yet.'} Backups are encrypted and include attached files.</p>
          <div className="inline">
            <button type="button" onClick={p.onExport}>Export</button>
            <button type="button" className="secondary" onClick={p.onCheckBackup}>Check a backup</button>
            <button type="button" className="secondary" onClick={p.onRestore}>Restore</button>
            {p.passkey && <button type="button" className="secondary" onClick={p.onRecoveryExport}>Recovery Export</button>}
            <button type="button" className="secondary" onClick={p.onImport}>Import spreadsheet</button>
          </div>
          {p.passkey && <p className="hint">Recovery Export makes a backup with a new password, using only your passkey.</p>}
          {p.copies.map((copy) => (
            <div key={copy.key} className="attachment">
              <span>{copy.label}</span>
              <span className="inline">
                <button type="button" className="secondary small" aria-label={`Download: ${copy.label}`} onClick={() => p.onSaveCopy(copy)}>Download</button>
                <button type="button" className="secondary small danger-text" aria-label={`Delete: ${copy.label}`} onClick={() => p.onDeleteCopy(copy)}>Delete</button>
              </span>
            </div>
          ))}
        </Section>

        <Section title="Cloud sync">
          {p.syncConfig ? (
            <>
              <p className="sync-info">
                <span className={`sync-dot sync-dot--${p.syncStatus}`} aria-hidden="true" />
                <span>{p.syncConfig.username}: {SYNC_LABELS[p.syncStatus]}</span>
              </p>
              <div className="inline">
                <button type="button" className="secondary" onClick={p.onSyncNow}>Sync</button>
                <button type="button" className="secondary danger-text" onClick={p.onSyncDisconnect}>Disconnect</button>
              </div>
            </>
          ) : p.syncOpen ? p.syncPanel : (
            <>
              <p>Off. Your vault is only on this device.</p>
              <button type="button" className="secondary" onClick={p.onSyncOpen}>Enable Cloud Sync</button>
            </>
          )}
        </Section>

        <Section title="Appearance">
          <button type="button" className="secondary" onClick={p.onToggleTheme}>{p.theme === 'dark' ? 'Use light theme' : 'Use dark theme'}</button>
        </Section>
      </div>
    </div>
  )
}

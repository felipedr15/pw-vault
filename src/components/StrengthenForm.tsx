import { useState } from 'react'
import type { FormEvent } from 'react'

type StrengthenFormProps = {
  lastBackup: string | null
  synced: boolean
  onExport: () => void
  // Resolves to an error message, or null when the vault was converted.
  onConfirm: () => Promise<string | null>
  onCancel: () => void
}

export function StrengthenForm({ lastBackup, synced, onExport, onConfirm, onCancel }: StrengthenFormProps) {
  const [backedUp, setBackedUp] = useState(false)
  const [understood, setUnderstood] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!backedUp || !understood) return
    setBusy(true)
    setError('')
    const problem = await onConfirm()
    setBusy(false)
    if (problem) setError(problem)
  }

  return (
    <form onSubmit={submit} className="stack">
      <h2>Strengthen encryption</h2>
      <p>This cannot be undone. Your entries, master password and passkey stay the same, but:</p>
      <ul className="consequences">
        <li>Earlier versions of this app can no longer open this vault, or any backup you make afterwards.</li>
        {synced && <li>Your other synced devices stop syncing until you do the same on each of them.</li>}
        <li>Backups you already have still open, with the password they were made with.</li>
      </ul>
      <p className="sync-note">
        {lastBackup ? `Last backup from this device: ${new Date(lastBackup).toLocaleString()}.` : 'No backup made from this device yet.'}
      </p>
      <button type="button" className="secondary" onClick={onExport} disabled={busy}>Export a backup now</button>
      <label className="check">
        <input type="checkbox" checked={backedUp} onChange={(e) => setBackedUp(e.target.checked)} />
        <span>I have a current backup and have checked that it opens</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        <span>I understand that this cannot be undone</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="inline">
        <button type="submit" disabled={busy || !backedUp || !understood}>{busy ? 'Re-encrypting…' : 'Strengthen permanently'}</button>
        <button type="button" className="secondary" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  )
}

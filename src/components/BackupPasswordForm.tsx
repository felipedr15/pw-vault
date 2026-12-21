import { useState } from 'react'
import type { FormEvent } from 'react'

type BackupPasswordFormProps = {
  purpose: 'restore' | 'check'
  filename: string
  // Resolves to an error message, or null when the backup was opened.
  onSubmit: (password: string) => Promise<string | null>
  onCancel: () => void
}

export function BackupPasswordForm({ purpose, filename, onSubmit, onCancel }: BackupPasswordFormProps) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setBusy(true)
    setError(await onSubmit(password) ?? '')
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="stack">
      <h2>Backup password</h2>
      <p role="status">{purpose === 'restore' ? 'Restore failed' : 'Check failed'} with your current master password. Enter the password {filename} was made with.</p>
      <label>
        Password of this backup
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="inline">
        <button type="submit" disabled={busy}>{busy ? 'Opening…' : purpose === 'restore' ? 'Restore' : 'Check'}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { AttachmentMeta } from '../types'
import { STORAGE_KEY } from '../lib/constants'
import { createRecoveryBackup } from '../lib/crypto'
import { passkeyMessage, unlockWithPasskey } from '../lib/webauthn'
import { addAttachments } from '../lib/backup'
import { loadFile } from '../lib/attachmentStore'

export function RecoveryExportForm({ attachments, onCancel }: { attachments: AttachmentMeta[]; onCancel: () => void }) {
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [download, setDownload] = useState<{ url: string; filename: string; count: number; missing: string[] } | null>(null)
  const active = useRef(false)
  const pending = useRef(false)
  const downloadUrl = useRef<string | null>(null)

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      if (downloadUrl.current) URL.revokeObjectURL(downloadUrl.current)
      downloadUrl.current = null
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending.current || download) return
    setError('')
    if (newPassword.length < 16) {
      setError('Use at least 16 characters for the recovery password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    pending.current = true
    setBusy(true)
    try {
      const originalBlob = localStorage.getItem(STORAGE_KEY)
      if (!originalBlob) throw new Error('No existing vault found.')
      // Require a fresh user-verified passkey operation; never show or copy the old password.
      const unlocked = await unlockWithPasskey()
      if (!active.current) return
      if (!('ok' in unlocked)) {
        setError(`${passkeyMessage(unlocked)} Your vault is unchanged.`)
        return
      }
      const currentPassword = unlocked.ok
      if (newPassword === currentPassword) {
        setError('Choose a different recovery password.')
        return
      }
      const result = await createRecoveryBackup(currentPassword, newPassword, originalBlob)
      const { backup, missing } = await addAttachments(result.backup, attachments, loadFile)
      if (!active.current) return
      if (localStorage.getItem(STORAGE_KEY) !== originalBlob) {
        setError('The vault changed during recovery. Retry after synchronization finishes.')
        return
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      }))
      downloadUrl.current = url
      setDownload({ url, filename: `vault-recovery-${result.backup.exportedAt}.json`, count: result.count, missing })
      setNewPassword('')
      setConfirmPassword('')
    } catch {
      if (active.current) setError('Recovery export could not be verified. Your vault is unchanged.')
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="stack">
      <h2>Recovery Export</h2>
      <p className="sync-note">
        Create a separate encrypted backup using a new password and your registered passkey.
        This does not change your existing vault, passkey, master password, or cloud data.
      </p>
      {download ? (
        <>
          <p role="status">Verified backup of {download.count} entries. Save it securely before closing.</p>
          {download.missing.length > 0 && (
            <p className="error" role="alert">Not in this backup, because they are missing or damaged on this device: {download.missing.join(', ')}</p>
          )}
          <a className="secondary" href={download.url} download={download.filename}>Download recovery backup</a>
          <p className="sync-note">
            Restore into a separate vault using the new recovery password. Keep cloud sync off until verified.
          </p>
          <button type="button" onClick={onCancel}>Done</button>
        </>
      ) : (
        <>
          <label>
            New recovery password
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password" minLength={16} disabled={busy} required />
          </label>
          <label>
            Confirm recovery password
            <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password" minLength={16} disabled={busy} required />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="inline">
            <button type="submit" disabled={busy}>{busy ? 'Verifying…' : 'Verify passkey and prepare backup'}</button>
            <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
          </div>
        </>
      )}
    </form>
  )
}

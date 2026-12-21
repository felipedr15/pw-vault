import { useState } from 'react'
import type { FormEvent } from 'react'
import { passkeyMessage, unlockWithPasskey } from '../lib/webauthn'

type ReauthFormProps = {
  passkey: boolean
  verify: (password: string) => boolean
  onDone: (ok: boolean) => void
}

const PASSKEY_MISMATCH = 'This passkey no longer matches the vault. Use your master password.'

export function ReauthForm({ passkey, verify, onDone }: ReauthFormProps) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (verify(password)) onDone(true)
    else setError('Incorrect master password.')
  }
  const usePasskey = async () => {
    const result = await unlockWithPasskey()
    if ('ok' in result && verify(result.ok)) onDone(true)
    else setError('ok' in result ? PASSKEY_MISMATCH : passkeyMessage(result))
  }

  return (
    <form onSubmit={submit} className="stack">
      <h2>Confirm it’s you</h2>
      <p className="sync-note">This action needs a recent sign-in.</p>
      {passkey && <button type="button" className="biometric-btn" onClick={usePasskey}>Confirm with passkey</button>}
      <label>
        Confirm master password
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="inline">
        <button type="submit">Confirm</button>
        <button type="button" className="secondary" onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  )
}

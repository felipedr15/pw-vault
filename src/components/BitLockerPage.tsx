import { useState } from 'react'
import type { VaultItem } from '../types'
import { getField } from '../lib/entryTypes'
import { checkRecoveryKey, formatRecoveryKey, matchesKeyId } from '../lib/bitlocker'

type BitLockerPageProps = {
  items: VaultItem[]
  confirmUser: () => Promise<boolean>
  onCopy: (value: string, label: string, sensitive?: boolean) => void
  onOpen: (item: VaultItem) => void
  onAdd: () => void
}

function KeyCard({ item, confirmUser, onCopy, onOpen }: Omit<BitLockerPageProps, 'items' | 'onAdd'> & { item: VaultItem }) {
  const [shown, setShown] = useState(false)
  const [keyId, key] = [getField(item, 'keyId'), getField(item, 'recoveryKey')]
  const check = checkRecoveryKey(key)

  return (
    <article className="card key-card">
      <div className="key-card-head">
        <h3>{item.title}</h3>
        <span className={`badge ${check.valid ? 'badge--ok' : 'badge--warn'}`}>{check.valid ? 'Format valid' : 'Check this key'}</span>
      </div>
      <dl>
        <div><dt>Computer</dt><dd>{getField(item, 'device') || 'Not set'}</dd></div>
        <div><dt>Drive</dt><dd>{getField(item, 'drive') || 'Not set'}</dd></div>
        <div><dt>Key ID</dt><dd className="mono">{keyId ? <><strong>{keyId.slice(0, 8)}</strong>{keyId.slice(8)}</> : 'Not set'}</dd></div>
      </dl>
      {!check.valid && check.message && <p className="hint hint--warn">{check.message}</p>}
      {shown && (check.valid
        ? <ol className="key-groups mono" aria-label="Recovery password">{formatRecoveryKey(key).split('-').map((g, i) => <li key={i}>{g}</li>)}</ol>
        : <p className="mono">{key}</p>)}
      <div className="inline">
        <button type="button" className="secondary small" aria-label={`${shown ? 'Hide' : 'Show'} recovery password of ${item.title}`}
          onClick={async () => { if (shown || await confirmUser()) setShown(!shown) }}>{shown ? 'Hide' : 'Show'}</button>
        <button type="button" className="secondary small" aria-label={`Copy recovery password of ${item.title}`}
          onClick={() => onCopy(key, 'Recovery password', true)}>Copy</button>
        <button type="button" className="secondary small" aria-label={`Details of ${item.title}`} onClick={() => onOpen(item)}>Details</button>
      </div>
    </article>
  )
}

export function BitLockerPage({ items, onAdd, ...actions }: BitLockerPageProps) {
  const [search, setSearch] = useState('')
  const keys = items.filter((i) => i.type === 'bitlocker').sort((a, b) => a.title.localeCompare(b.title))
  const typed = search.replace(/[^0-9a-f]/gi, '')
  const found = typed.length >= 4 ? keys.filter((i) => matchesKeyId(getField(i, 'keyId'), typed)) : keys

  return (
    <div className="page">
      <div className="page-head">
        <h2>BitLocker recovery keys</h2>
        <button type="button" onClick={onAdd}>Add key</button>
      </div>
      <p className="hint">
        These are recovery passwords that Windows created. Copy each one from Windows, a printout or your Microsoft account.
        A valid format does not prove that a key unlocks a drive.
      </p>
      {keys.length > 0 && (
        <label>
          Find by key ID
          <input className="mono" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" spellCheck={false}
            placeholder="First 8 characters from the blue recovery screen" />
        </label>
      )}
      <p role="status" className="entry-count">
        {typed.length >= 4 ? (found.length ? `${found.length} matching` : 'No key with this ID is saved here') : `${keys.length} saved`}
      </p>
      <div className="item-list">{found.map((item) => <KeyCard key={item.id} item={item} {...actions} />)}</div>
      {keys.length === 0 && <p className="empty">No BitLocker keys yet.</p>}
    </div>
  )
}

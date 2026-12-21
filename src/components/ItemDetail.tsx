import { useState } from 'react'
import type { AttachmentMeta, VaultItem } from '../types'
import type { FieldDef } from '../lib/entryTypes'
import { fieldsFor, getField, typeOf } from '../lib/entryTypes'
import { formatSize } from '../lib/attachments'
import { getPasswordAge, safeUrl } from '../lib/utils'

type ItemDetailProps = {
  item: VaultItem
  reusedBy: string[]
  onEdit: (item: VaultItem) => void
  onDelete: (id: string, title: string) => void
  onCopy: (value: string, label: string) => void
  onDownload: (file: AttachmentMeta) => void
  // Resolves to true once the user has recently proved who they are.
  confirmUser: () => Promise<boolean>
}

type FieldRowProps = {
  def: FieldDef
  value: string
  guard: () => Promise<boolean>
  onCopy: (value: string, label: string) => void
}

function FieldRow({ def, value, guard, onCopy }: FieldRowProps) {
  const [shown, setShown] = useState(false)
  const url = def.input === 'url' ? safeUrl(value) : null
  const name = def.label.toLowerCase()
  return (
    <div className="detail-row">
      <span className="detail-label">{def.label}</span>
      <div className="detail-value">
        {url
          ? <a href={url} target="_blank" rel="noopener noreferrer">{value}</a>
          : <span className={def.secret ? 'masked' : undefined}>{def.secret && !shown ? '••••••••••••' : value}</span>}
        <span className="detail-actions">
          {def.secret && (
            <button type="button" className="secondary small" aria-label={`${shown ? 'Hide' : 'Show'} ${name}`} onClick={async () => { if (shown || await guard()) setShown(!shown) }}>
              {shown ? 'Hide' : 'Show'}
            </button>
          )}
          <button type="button" className="secondary small" aria-label={`Copy ${name}`} onClick={async () => { if (await guard()) onCopy(value, def.label) }}>Copy</button>
        </span>
      </div>
    </div>
  )
}

export function ItemDetail({ item, reusedBy, onEdit, onDelete, onCopy, onDownload, confirmUser }: ItemDetailProps) {
  const type = typeOf(item)
  const age = getPasswordAge(item)
  const files = item.attachments ?? []

  return (
    <div className="stack">
      <div className="item-title">
        <span aria-hidden="true">{type.icon}</span>
        <h2 style={{ margin: 0 }}>{item.title}</h2>
      </div>
      <p className="updated">{type.label}{item.favorite ? ' · ★ Favorite' : ''}</p>
      {fieldsFor(item).map((def) => {
        const value = getField(item, def.key)
        return value ? <FieldRow key={def.key} def={def} value={value} onCopy={onCopy}
          guard={async () => !(def.secret && type.sensitive) || confirmUser()} /> : null
      })}
      {item.notes && (
        <div className="detail-row">
          <span className="detail-label">{type.id === 'note' ? 'Note' : 'Notes'}</span>
          <span className="notes">{item.notes}</span>
        </div>
      )}
      {files.length > 0 && (
        <div className="detail-row">
          <span className="detail-label">Files</span>
          <div className="stack">
            {files.map((file) => (
              <div key={file.id} className="attachment">
                <span>{file.name} <small>({formatSize(file.size)})</small></span>
                <button type="button" className="secondary small" aria-label={`Download ${file.name}`} onClick={() => onDownload(file)}>Download</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {item.tags.length > 0 && (
        <div className="item-tags">
          {item.tags.map((tag) => <span key={tag} className="tag-label">{tag}</span>)}
        </div>
      )}
      {item.password && age > 180 && <p className="age-warning">Password not changed in {age} days</p>}
      {reusedBy.length > 0 && <p className="age-warning">Same password as {reusedBy.join(', ')}</p>}
      <p className="updated">Updated {new Date(item.updatedAt).toLocaleString()}</p>
      <div className="inline">
        <button type="button" onClick={() => onEdit(item)}>Edit</button>
        <button type="button" className="danger" onClick={() => onDelete(item.id, item.title)}>Delete</button>
      </div>
    </div>
  )
}

import { useState } from 'react'
import type { ChangeEvent, FormEvent, KeyboardEvent } from 'react'
import type { EntryFormData, PreparedAttachment, VaultItem } from '../types'
import { ENTRY_TYPES, fieldsFor, getField, missingField, setField, typeOf } from '../lib/entryTypes'
import { encryptAttachment, formatSize } from '../lib/attachments'
import { entriesUsing } from '../lib/reuse'
import { TAG_OPTIONS } from '../lib/constants'
import { FieldInput } from './FieldInput'

type EntryFormProps = {
  mode: 'add' | 'edit'
  initialData: EntryFormData
  knownTags: string[]
  items: VaultItem[]
  editingId: string | null
  onSave: (data: EntryFormData, newFiles: PreparedAttachment[]) => Promise<void>
  onCancel: () => void
}

export function EntryForm({ mode, initialData, knownTags, items, editingId, onSave, onCancel }: EntryFormProps) {
  const [form, setForm] = useState<EntryFormData>(initialData)
  const [newFiles, setNewFiles] = useState<PreparedAttachment[]>([])
  const [customTagInput, setCustomTagInput] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const known = ENTRY_TYPES.some((t) => t.id === form.type)
  const tagChoices = [...new Set([...TAG_OPTIONS, ...knownTags, ...form.tags])]

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const missing = missingField(form)
    if (missing) { setError(`${missing} is required.`); return }
    setError('')
    setBusy(true)
    try {
      const kept = new Set(form.attachments.map((a) => a.id))
      await onSave(form, newFiles.filter((f) => kept.has(f.meta.id)))
    } catch (err) { setError(err instanceof Error && err.message ? err.message : 'Could not save. Nothing was changed.') }
    setBusy(false)
  }

  const toggleTag = (tag: string) => {
    setForm((current) => ({
      ...current,
      tags: current.tags.includes(tag) ? current.tags.filter((t) => t !== tag) : [...current.tags, tag],
    }))
  }

  const addCustomTag = () => {
    const trimmed = customTagInput.trim()
    if (trimmed && !form.tags.includes(trimmed)) toggleTag(trimmed)
    setCustomTagInput('')
  }

  const handleCustomTagKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); addCustomTag() }
  }

  const addFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const files = [...(input.files ?? [])]
    setError('')
    setBusy(true)
    try {
      for (const file of files) {
        const prepared = await encryptAttachment(file.name, file.type, new Uint8Array(await file.arrayBuffer()))
        setNewFiles((current) => [...current, prepared])
        setForm((current) => ({ ...current, attachments: [...current.attachments, prepared.meta] }))
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not read that file.') }
    input.value = ''
    setBusy(false)
  }

  return (
    <form onSubmit={handleSubmit} className="stack" autoComplete="off">
      <h2>{mode === 'edit' ? 'Edit Entry' : 'Add Entry'}</h2>
      <label>
        Type
        <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {!known && <option value={form.type}>{typeOf(form).label}</option>}
          {ENTRY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label>
        Title
        <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Example: Gmail" required />
      </label>
      {fieldsFor(form).map((field) => (
        <FieldInput key={field.key} def={field} entryType={form.type} value={getField(form, field.key)}
          usedBy={field.generate ? entriesUsing(items, getField(form, field.key), editingId ?? undefined).map((i) => i.title) : []}
          onChange={(value) => setForm((current) => setField(current, field.key, value))} />
      ))}
      <label>
        {form.type === 'note' ? 'Note' : 'Notes'}
        <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={form.type === 'note' ? 8 : 3} />
      </label>
      <div className="field">
        <label>
          Attach files
          <input type="file" multiple onChange={addFiles} disabled={busy} />
        </label>
        <p className="hint">Encrypted on this device, up to 10 MB each. Cloud sync does not carry files, but Export does.</p>
        {form.attachments.map((file) => (
          <div key={file.id} className="attachment">
            <span>{file.name} <small>({formatSize(file.size)})</small></span>
            <button type="button" className="secondary small danger-text" aria-label={`Remove ${file.name}`}
              onClick={() => setForm((c) => ({ ...c, attachments: c.attachments.filter((a) => a.id !== file.id) }))}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={form.favorite} onChange={(e) => setForm({ ...form, favorite: e.target.checked })} />
        Favorite
      </label>
      <div>
        <p className="tag-label-heading">Tags</p>
        <div className="tag-buttons">
          {tagChoices.map((tag) => (
            <button key={tag} type="button" aria-pressed={form.tags.includes(tag)}
              className={`tag-button ${form.tags.includes(tag) ? 'active' : ''}`} onClick={() => toggleTag(tag)}>
              {tag}
            </button>
          ))}
        </div>
        <div className="custom-tag-input">
          <input
            aria-label="Custom tag"
            value={customTagInput}
            onChange={(e) => setCustomTagInput(e.target.value)}
            onKeyDown={handleCustomTagKeyDown}
            placeholder="Custom tag…"
          />
          <button type="button" className="secondary" onClick={addCustomTag} disabled={!customTagInput.trim()}>
            Add
          </button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="inline">
        <button type="submit" disabled={busy}>{mode === 'edit' ? 'Update' : 'Save'}</button>
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

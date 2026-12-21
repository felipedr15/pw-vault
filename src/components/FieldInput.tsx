import { useMemo, useState } from 'react'
import type { FieldDef } from '../lib/entryTypes'
import { checkKeyId, checkRecoveryKey, formatRecoveryKey } from '../lib/bitlocker'
import { estimateStrength } from '../lib/strength'
import { Generator } from './Generator'

type FieldInputProps = {
  def: FieldDef
  entryType: string
  value: string
  // Titles of other entries that already use this password.
  usedBy: string[]
  onChange: (value: string) => void
}

export function FieldInput({ def, entryType, value, usedBy, onChange }: FieldInputProps) {
  const [shown, setShown] = useState(false)
  const [generating, setGenerating] = useState(false)
  const strength = useMemo(() => (def.generate ? estimateStrength(value) : null), [def, value])
  const check = def.key === 'recoveryKey' ? checkRecoveryKey(value)
    : def.key === 'keyId' && entryType === 'bitlocker' ? checkKeyId(value) : null

  const common = {
    value,
    required: def.required,
    placeholder: def.placeholder,
    autoComplete: def.secret ? 'new-password' : 'off',
    spellCheck: false,
    autoCapitalize: 'off',
  }

  let input
  if (def.options) {
    const options = value && !def.options.includes(value) ? [value, ...def.options] : def.options
    input = (
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not set</option>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    )
  } else if (def.input === 'multiline') {
    input = (
      <textarea {...common} rows={4} className={`mono ${def.secret && !shown ? 'obscured' : ''}`}
        onChange={(e) => onChange(e.target.value)} />
    )
  } else {
    input = (
      <input {...common} className={def.secret ? 'mono' : undefined}
        type={def.secret && !shown ? 'password' : def.input === 'date' ? 'date' : 'text'}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { if (def.key === 'recoveryKey' && check?.valid) onChange(formatRecoveryKey(value)) }} />
    )
  }

  return (
    <div className="field">
      <label>{def.label}{input}</label>
      {def.secret && (
        <div className="inline">
          <button type="button" className="secondary small" aria-label={`${shown ? 'Hide' : 'Show'} ${def.label.toLowerCase()}`} onClick={() => setShown((v) => !v)}>
            {shown ? 'Hide' : 'Show'}
          </button>
          {def.generate && (
            <button type="button" className="secondary small" aria-label={`Generate ${def.label.toLowerCase()}`} aria-expanded={generating} onClick={() => setGenerating((v) => !v)}>
              Generate
            </button>
          )}
        </div>
      )}
      {generating && (
        <Generator useLabel="Use this value" onUse={(next) => { onChange(next); setGenerating(false) }} />
      )}
      {check?.message && <p className={check.valid ? 'hint' : 'hint hint--warn'} role="status">{check.message}</p>}
      {strength && value && (
        <div className="strength">
          <div className={`strength-bar score-${strength.score}`} />
          <p>Strength: {strength.label}{strength.advice && `. ${strength.advice}`}</p>
        </div>
      )}
      {usedBy.length > 0 && (
        <p className="hint hint--warn" role="status">
          Already used by {usedBy.slice(0, 3).join(', ')}{usedBy.length > 3 && ` and ${usedBy.length - 3} more`}. Use a different password for each account.
        </p>
      )}
    </div>
  )
}

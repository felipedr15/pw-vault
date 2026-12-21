import { useRef, useState } from 'react'
import { DEFAULT_PASSPHRASE, DEFAULT_PASSWORD, LIMITS, generatePassphrase, generatePassword, generatePin } from '../lib/generator'
import type { Generated, PassphraseOptions, PasswordOptions } from '../lib/generator'

type Mode = 'password' | 'passphrase' | 'pin'
type Settings = { mode: Mode; password: PasswordOptions; passphrase: PassphraseOptions; pin: number }

type GeneratorProps = {
  onCopy?: (value: string) => void
  onUse: (value: string) => void
  useLabel: string
}

const START: Settings = { mode: 'password', password: DEFAULT_PASSWORD, passphrase: DEFAULT_PASSPHRASE, pin: 6 }
const MODES: [Mode, string][] = [['password', 'Password'], ['passphrase', 'Passphrase'], ['pin', 'PIN']]
const KINDS: ['upper' | 'lower' | 'digits' | 'symbols', string][] =
  [['upper', 'A–Z'], ['lower', 'a–z'], ['digits', '0–9'], ['symbols', 'Symbols']]

const rate = (bits: number) => (bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4)
const RATINGS = ['', 'Weak', 'Fair', 'Good', 'Strong']

export function Generator({ onCopy, onUse, useLabel }: GeneratorProps) {
  const [settings, setSettings] = useState(START)
  const [result, setResult] = useState<Generated>(() => generatePassword())
  const [error, setError] = useState('')
  const latest = useRef(0)

  const generate = async (next: Settings) => {
    latest.current += 1
    const turn = latest.current
    setSettings(next)
    try {
      const made = next.mode === 'password' ? generatePassword(next.password)
        : next.mode === 'pin' ? generatePin(next.pin) : await generatePassphrase(next.passphrase)
      if (turn !== latest.current) return
      setResult(made)
      setError('')
    } catch (e) {
      if (turn !== latest.current) return
      setResult({ value: '', bits: 0 })
      setError(e instanceof Error ? e.message : 'Could not generate.')
    }
  }
  const { mode, password, passphrase, pin } = settings
  const setPassword = (change: Partial<PasswordOptions>) => generate({ ...settings, password: { ...password, ...change } })
  const setPassphrase = (change: Partial<PassphraseOptions>) => generate({ ...settings, passphrase: { ...passphrase, ...change } })
  const [size, setSize] = mode === 'password' ? [password.length, (length: number) => setPassword({ length })]
    : mode === 'passphrase' ? [passphrase.words, (words: number) => setPassphrase({ words })]
      : [pin, (n: number) => generate({ ...settings, pin: n })]
  const score = rate(result.bits)

  return (
    <div className="stack generator">
      <div className="segmented" role="group" aria-label="What to generate">
        {MODES.map(([id, label]) => (
          <button key={id} type="button" className={mode === id ? '' : 'secondary'} aria-pressed={mode === id}
            onClick={() => generate({ ...settings, mode: id })}>{label}</button>
        ))}
      </div>
      <output className="generated mono" aria-label="Generated value">{result.value}</output>
      {result.value && (
        <div className="strength">
          <div className={`strength-bar score-${score}`} />
          <p>{mode === 'pin'
            ? 'A PIN is only safe where attempts are limited, such as a phone or bank card.'
            : `${RATINGS[score]}, about ${result.bits} bits`}</p>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <label>
        {mode === 'passphrase' ? 'Words' : 'Length'}: {size}
        <input type="range" min={LIMITS[mode][0]} max={mode === 'password' ? 64 : LIMITS[mode][1]} value={size}
          onChange={(e) => setSize(Number(e.target.value))} />
      </label>
      {mode === 'password' && (
        <>
          <div className="checks">
            {KINDS.map(([key, label]) => (
              <label key={key} className="check">
                <input type="checkbox" checked={password[key]} onChange={(e) => setPassword({ [key]: e.target.checked })} />{label}
              </label>
            ))}
            <label className="check">
              <input type="checkbox" checked={password.avoidAmbiguous} onChange={(e) => setPassword({ avoidAmbiguous: e.target.checked })} />
              Avoid look-alikes (O 0 I l 1)
            </label>
          </div>
          {password.symbols && (
            <label>Allowed symbols
              <input className="mono" value={password.symbolSet} autoComplete="off" onChange={(e) => setPassword({ symbolSet: e.target.value })} />
            </label>
          )}
          <label>Never use these characters
            <input className="mono" value={password.exclude} autoComplete="off" onChange={(e) => setPassword({ exclude: e.target.value })} />
          </label>
        </>
      )}
      {mode === 'passphrase' && (
        <div className="checks">
          <label className="check">Separator
            <select value={passphrase.separator} onChange={(e) => setPassphrase({ separator: e.target.value })}>
              <option value="-">Hyphen</option><option value=" ">Space</option><option value=".">Period</option><option value="_">Underscore</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={passphrase.capitalize} onChange={(e) => setPassphrase({ capitalize: e.target.checked })} />Capitalize
          </label>
          <label className="check">
            <input type="checkbox" checked={passphrase.number} onChange={(e) => setPassphrase({ number: e.target.checked })} />Add a number
          </label>
        </div>
      )}
      <div className="inline">
        <button type="button" disabled={!result.value} onClick={() => onUse(result.value)}>{useLabel}</button>
        {onCopy && <button type="button" className="secondary" disabled={!result.value} onClick={() => onCopy(result.value)}>Copy</button>}
        <button type="button" className="secondary" onClick={() => generate(settings)}>New value</button>
      </div>
    </div>
  )
}

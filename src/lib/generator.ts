export type PasswordOptions = {
  length: number
  upper: boolean
  lower: boolean
  digits: boolean
  symbols: boolean
  symbolSet: string
  avoidAmbiguous: boolean
  exclude: string
}
export type PassphraseOptions = { words: number; separator: string; capitalize: boolean; number: boolean }
export type Generated = { value: string; bits: number }

export const DEFAULT_SYMBOLS = '!@#$%&*?-_+='
export const LIMITS = { password: [8, 128], passphrase: [4, 12], pin: [4, 12] } as const
export const DEFAULT_PASSWORD: PasswordOptions = {
  length: 20, upper: true, lower: true, digits: true, symbols: true,
  symbolSet: DEFAULT_SYMBOLS, avoidAmbiguous: true, exclude: '',
}
export const DEFAULT_PASSPHRASE: PassphraseOptions = { words: 6, separator: '-', capitalize: false, number: false }

const AMBIGUOUS = 'O0oIl1|'

// Values at the top of the range that would favor low results are drawn again.
export function randomIndex(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 2 ** 32) throw new Error('Invalid range.')
  const limit = Math.floor(2 ** 32 / maxExclusive) * maxExclusive
  const draw = new Uint32Array(1)
  do { crypto.getRandomValues(draw) } while (draw[0] >= limit)
  return draw[0] % maxExclusive
}

const pick = <T>(from: ArrayLike<T>): T => from[randomIndex(from.length)]
const clamp = (n: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, Math.floor(n) || min))

function shuffle<T>(values: T[]): T[] {
  for (let i = values.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1)
    ;[values[i], values[j]] = [values[j], values[i]]
  }
  return values
}

export function characterSets(options: PasswordOptions): string[] {
  const banned = new Set((options.avoidAmbiguous ? AMBIGUOUS : '') + options.exclude)
  const used = new Set<string>()
  return [
    options.upper ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' : '',
    options.lower ? 'abcdefghijklmnopqrstuvwxyz' : '',
    options.digits ? '0123456789' : '',
    options.symbols ? options.symbolSet.replace(/\s/g, '') : '',
  ].map((set) => [...set].filter((c) => !banned.has(c) && !used.has(c) && used.add(c)).join(''))
    .filter(Boolean)
}

export function generatePassword(options: PasswordOptions = DEFAULT_PASSWORD): Generated {
  const sets = characterSets(options).map((set) => [...set])
  if (sets.length === 0) throw new Error('Choose at least one kind of character.')
  const length = clamp(options.length, LIMITS.password)
  const pool = sets.flat()
  // One character of each chosen kind, so sites that require them accept it.
  const chars = [...sets.map((set) => pick(set)), ...Array.from({ length: length - sets.length }, () => pick(pool))]
  return { value: shuffle(chars).join(''), bits: Math.floor(length * Math.log2(pool.length)) }
}

export async function generatePassphrase(options: PassphraseOptions = DEFAULT_PASSPHRASE): Promise<Generated> {
  const { WORDS } = await import('./wordlist.ts')
  const count = clamp(options.words, LIMITS.passphrase)
  const words = Array.from({ length: count }, () => pick(WORDS))
    .map((w) => (options.capitalize ? w[0].toUpperCase() + w.slice(1) : w))
  let bits = count * Math.log2(WORDS.length)
  if (options.number) {
    words[randomIndex(count)] += String(randomIndex(10))
    bits += Math.log2(10 * count)
  }
  return { value: words.join(options.separator), bits: Math.floor(bits) }
}

const isGuessablePin = (pin: string) => {
  const steps = new Set([...pin].slice(1).map((d, i) => Number(d) - Number(pin[i])))
  return steps.size === 1 && [-1, 0, 1].includes([...steps][0])
}

export function generatePin(length: number): Generated {
  const size = clamp(length, LIMITS.pin)
  let value
  do { value = Array.from({ length: size }, () => randomIndex(10)).join('') } while (isGuessablePin(value))
  return { value, bits: Math.floor(size * Math.log2(10)) }
}

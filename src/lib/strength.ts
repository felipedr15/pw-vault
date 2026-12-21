export type Strength = { score: number; label: string; advice: string }

const LABELS = ['Empty', 'Weak', 'Fair', 'Good', 'Strong']
const COMMON = ['password', 'passw0rd', 'letmein', 'welcome', 'admin', 'login', 'iloveyou', 'monkey', 'dragon', 'football',
  'baseball', 'sunshine', 'princess', 'master', 'shadow', 'superman', 'batman', 'trustno1', 'secret', 'access', 'qwerty',
  'summer', 'winter', 'spring', 'autumn', 'hello', 'freedom', 'whatever', 'starwars', 'computer', 'internet', 'changeme', 'default']
const RUNS = ['abcdefghijklmnopqrstuvwxyz', '01234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1qaz2wsx3edc']
const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' }

// Length of the predictable stretch starting at `at`, or 0.
function runLength(text: string, at: number): number {
  let best = 0
  let same = 1
  while (text[at + same] === text[at]) same += 1
  if (same >= 3) best = same
  for (const line of RUNS.flatMap((r) => [r, [...r].reverse().join('')])) {
    const from = line.indexOf(text[at])
    if (from < 0) continue
    let n = 1
    while (line[from + n] !== undefined && line[from + n] === text[at + n]) n += 1
    if (n >= 3) best = Math.max(best, n)
  }
  return best
}

// A rough estimate, worked out on the device. It only knows common words and
// patterns, so it cannot tell whether a password has leaked.
export function estimateStrength(value: string): Strength {
  if (!value) return { score: 0, label: LABELS[0], advice: '' }
  const lower = value.toLowerCase()
  const plain = [...lower].map((c) => LEET[c] ?? c).join('')
  const pool = (/[a-z]/.test(value) ? 26 : 0) + (/[A-Z]/.test(value) ? 26 : 0) + (/\d/.test(value) ? 10 : 0) +
    (/[^A-Za-z0-9]/.test(value) ? 20 : 0)
  const perChar = Math.log2(pool)

  let bits = 0
  let predictable = false
  const words = value.split(/[\s._-]+/)
  if (words.length >= 3 && words.every((w) => /^[A-Za-z]?[a-z]{2,}\d{0,2}$/.test(w))) {
    // A phrase is only as strong as its number of different words.
    bits = new Set(words.map((w) => w.toLowerCase())).size * 12.9
  } else {
    for (let i = 0; i < value.length;) {
      const word = COMMON.find((w) => lower.startsWith(w, i) || plain.startsWith(w, i))
      const year = /^(19|20)\d\d/.test(value.slice(i)) ? 4 : 0
      const skip = Math.max(word?.length ?? 0, year, runLength(lower, i))
      predictable ||= skip > 0
      bits += skip ? 6 : perChar
      i += skip || 1
    }
  }

  const score = bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4
  const advice = score >= 3 ? '' : predictable
    ? 'Contains a common word, year or sequence.'
    : value.length < 12 ? 'Make it longer.' : 'Use more kinds of characters or more words.'
  return { score, label: LABELS[score], advice }
}

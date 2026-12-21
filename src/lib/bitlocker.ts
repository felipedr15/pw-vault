// Format checks for BitLocker recovery passwords. This app only stores keys that
// Windows created. It never generates them, and a valid format does not prove
// that a key unlocks any particular drive.

export function formatRecoveryKey(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 48)
  return digits.match(/.{1,6}/g)?.join('-') ?? ''
}

// Each of the 8 groups encodes a 16-bit number multiplied by 11, so a single
// mistyped digit is always caught, along with the group it is in.
export function checkRecoveryKey(value: string): { valid: boolean; message: string } {
  if (!value.trim()) return { valid: false, message: '' }
  if (/[^\d\s-]/.test(value)) return { valid: false, message: 'A recovery password contains digits only.' }
  const digits = value.replace(/\D/g, '')
  if (digits.length !== 48) return { valid: false, message: `${digits.length} of 48 digits.` }
  const bad = digits.match(/.{6}/g)!.flatMap((group, i) => {
    const n = Number(group)
    return n % 11 === 0 && n / 11 < 65536 ? [] : [i + 1]
  })
  if (bad.length) return { valid: false, message: `Check group ${bad.join(', ')}: likely a typing mistake.` }
  return { valid: true, message: 'Format is valid. This does not test the key against a drive.' }
}

const KEY_ID = /^\{?([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i

export function checkKeyId(value: string): { valid: boolean; message: string } {
  const v = value.trim()
  if (!v) return { valid: false, message: '' }
  if (KEY_ID.test(v)) return { valid: true, message: '' }
  if (/^[0-9a-f]{8}$/i.test(v)) return { valid: true, message: 'First 8 characters only. Save the full ID if you have it.' }
  return { valid: false, message: 'A key ID usually looks like 1A2B3C4D-0000-0000-0000-000000000000.' }
}

// The recovery screen shows the key ID, sometimes only its first 8 characters.
export function matchesKeyId(stored: string, typed: string): boolean {
  const clean = (v: string) => v.toLowerCase().replace(/[^0-9a-f]/g, '')
  const [a, b] = [clean(stored), clean(typed)]
  return b.length >= 4 && a.length > 0 && (a.startsWith(b) || b.startsWith(a))
}

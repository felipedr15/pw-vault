import assert from 'node:assert/strict'
import test from 'node:test'
import { checkKeyId, checkRecoveryKey, formatRecoveryKey, matchesKeyId } from '../src/lib/bitlocker.ts'

// Built only to satisfy the format. Belongs to no drive.
const groups = [1, 2, 3, 4, 5, 6, 7, 65535].map((n) => String(n * 11).padStart(6, '0'))
const KEY = groups.join('-')

test('accepts a well-formed key with dashes, spaces or neither', () => {
  for (const sep of ['-', ' ', '', ' - ']) {
    assert.equal(checkRecoveryKey(groups.join(sep)).valid, true)
    assert.equal(formatRecoveryKey(groups.join(sep)), KEY)
  }
})
test('names the mistyped group for any single wrong digit', () => {
  for (let i = 0; i < 48; i += 1) {
    const digits = groups.join('').split('')
    digits[i] = String((Number(digits[i]) + 1) % 10)
    const result = checkRecoveryKey(digits.join(''))
    assert.equal(result.valid, false)
    assert.match(result.message, new RegExp(`group ${Math.floor(i / 6) + 1}:`))
  }
})
test('rejects wrong length, letters and out-of-range groups', () => {
  assert.match(checkRecoveryKey('123').message, /3 of 48/)
  assert.equal(checkRecoveryKey(`${KEY}x`).valid, false)
  assert.equal(checkRecoveryKey([...groups.slice(0, 7), String(65536 * 11)].join('-')).valid, false)
  assert.deepEqual(checkRecoveryKey(' '), { valid: false, message: '' })
})
test('key IDs: full, first 8 characters, and lookup', () => {
  const id = '1A2B3C4D-0000-0000-0000-000000000001'
  assert.equal(checkKeyId(id).valid, true)
  assert.equal(checkKeyId(`{${id}}`).valid, true)
  assert.equal(checkKeyId('1A2B3C4D').valid, true)
  assert.equal(checkKeyId('laptop').valid, false)
  assert.ok(matchesKeyId(id, '1a2b3c4d'))
  assert.ok(matchesKeyId('1A2B3C4D', id))
  assert.ok(!matchesKeyId(id, '1a2'))
  assert.ok(!matchesKeyId(id, '9999'))
  assert.ok(!matchesKeyId('', '1a2b3c4d'))
})

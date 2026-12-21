import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { DEFAULT_PASSWORD, characterSets, generatePassphrase, generatePassword, generatePin, randomIndex } from '../src/lib/generator.ts'
import { WORDS } from '../src/lib/wordlist.ts'
import { estimateStrength } from '../src/lib/strength.ts'
import { entriesUsing, reuseGroups } from '../src/lib/reuse.ts'

const opts = (over) => ({ ...DEFAULT_PASSWORD, ...over })
const many = (n, fn) => Array.from({ length: n }, fn)

test('random picks are uniform and stay in range', () => {
  // 10 buckets, 9 degrees of freedom: 40 would happen by chance about once in 100,000 runs.
  const n = 50_000
  const counts = new Array(10).fill(0)
  for (let i = 0; i < n; i += 1) counts[randomIndex(10)] += 1
  const chi = counts.reduce((sum, c) => sum + (c - n / 10) ** 2 / (n / 10), 0)
  assert.ok(chi < 40, `chi-squared ${chi}`)
  assert.equal(randomIndex(1), 0)
  for (const bad of [0, -1, 1.5, NaN, 2 ** 33]) assert.throws(() => randomIndex(bad))
})
test('draws that would bias the result are rejected', (t) => {
  const draws = [2 ** 32 - 1, 2 ** 32 - 6, 7]
  t.mock.method(crypto, 'getRandomValues', (a) => { a[0] = draws.shift(); return a })
  assert.equal(randomIndex(10), 7)
  assert.equal(draws.length, 0)
})
test('passwords use every chosen kind, the right length, and nothing excluded', () => {
  for (const value of many(300, () => generatePassword(opts({ length: 12, exclude: 'abc!' })).value)) {
    assert.equal(value.length, 12)
    for (const re of [/[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9]/]) assert.match(value, re)
    assert.doesNotMatch(value, /[O0oIl1abc!]/)
  }
  assert.match(generatePassword(opts({ upper: false, lower: false, symbols: false, length: 30 })).value, /^\d{30}$/)
  assert.equal(new Set(many(500, () => generatePassword().value)).size, 500)
})
test('length limits, custom symbols and impossible choices', () => {
  assert.equal(generatePassword(opts({ length: 1 })).value.length, 8)
  assert.equal(generatePassword(opts({ length: 9999 })).value.length, 128)
  assert.equal(generatePassword(opts({ length: NaN })).value.length, 8)
  assert.deepEqual(characterSets(opts({ upper: false, lower: false, digits: false, symbolSet: '~ ~^' })), ['~^'])
  assert.throws(() => generatePassword(opts({ upper: false, lower: false, digits: false, symbols: false })), /at least one/)
  assert.throws(() => generatePassword(opts({ upper: false, lower: false, symbols: false, exclude: '0123456789' })), /at least one/)
})
test('passphrases', async () => {
  assert.equal(new Set(WORDS).size, 7776)
  const { value, bits } = await generatePassphrase({ words: 6, separator: ' ', capitalize: false, number: false })
  assert.ok(value.split(' ').every((w) => WORDS.includes(w)))
  assert.equal(value.split(' ').length, 6)
  assert.equal(bits, 77)
  assert.match((await generatePassphrase({ words: 5, separator: '.', capitalize: true, number: true })).value, /^(?=.*\d)[A-Z][^.]*(\.[A-Z][^.]*){4}$/)
})
test('PINs have the right length and skip runs such as 1234 and 0000', () => {
  for (const { value } of many(3000, () => generatePin(4))) {
    assert.match(value, /^\d{4}$/)
    assert.ok(!['0000', '1234', '4321', '9999'].includes(value))
  }
  assert.equal(generatePin(12).value.length, 12)
})
test('strength feedback', () => {
  const score = (v) => estimateStrength(v).score
  assert.equal(score(''), 0)
  for (const weak of ['Password1!', 'P@ssw0rd2026', 'qwerty123456', 'aaaaaaaaaaaaaaaa', 'Summer2026!', '12345678901', 'abcdefghijkl', 'aB3$xy']) assert.equal(score(weak), 1, weak)
  assert.match(estimateStrength('Password1!').advice, /common/)
  assert.equal(score('horse horse horse horse'), 1)
  assert.equal(score('gravel-omen-tulip-basin-rover-knee-ample'), 4)
  for (const { value } of many(200, () => generatePassword())) assert.equal(score(value), 4, value)
})
test('reuse detection', () => {
  const item = (id, password, over = {}) => ({ id, title: id, username: '', password, website: '', notes: '', tags: [], updatedAt: '', ...over })
  const items = [item('a', 'same'), item('b', 'same'), item('c', 'other'), item('d', ''), item('e', ''),
    item('f', 'twice', { type: 'file', fields: { keyPassword: 'twice' } }), item('g', '', { type: 'file', fields: { keyPassword: 'same' } }),
    item('h', '', { type: 'api', fields: { secret: 'other' } })]
  assert.deepEqual(reuseGroups(items).map((g) => g.map((i) => i.id)), [['a', 'b', 'g']])
  assert.deepEqual(entriesUsing(items, 'same', 'a').map((i) => i.id), ['b', 'g'])
  assert.deepEqual(entriesUsing(items, ''), [])
})
test('the source never uses Math.random', async () => {
  for (const file of await readdir('src', { recursive: true })) {
    if (/\.tsx?$/.test(file)) assert.ok(!(await readFile(`src/${file}`, 'utf8')).includes('Math.random('), file)
  }
})

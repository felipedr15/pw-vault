// A D1 stand-in over real SQLite and a client that calls the Worker directly.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import worker from '../worker/index.js'

export const ORIGIN = 'https://vault.example.invalid'

let ip = 0

export function makeServer() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'))
  const DB = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => db.prepare(sql).get(...args) ?? null,
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
      }),
    }),
  }
  const request = async (method, path, { body, token, origin = ORIGIN } = {}) => {
    ip += 1 // a new address each time, because the Worker's rate limiter is shared by the whole process
    const res = await worker.fetch(new Request(`https://api.example.invalid${path}`, {
      method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      headers: { Origin: origin, 'CF-Connecting-IP': `synthetic-${ip}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    }), { DB, ALLOWED_ORIGIN: ORIGIN })
    return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) }
  }
  return { db, request }
}

export function makeStore(seed = {}) {
  const map = new Map(Object.entries(seed))
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => { map.set(k, String(v)) }, removeItem: (k) => { map.delete(k) } }
}

export function makeApi(server, token) {
  return {
    async get() {
      const { data } = await server.request('GET', '/api/vault', { token })
      return { blob: data.blob, version: data.updatedAt, conditional: data.conditionalWrites === true }
    },
    async put(blob, expected) {
      const { status, data } = await server.request('PUT', '/api/vault', { token, body: { blob, expectedUpdatedAt: expected } })
      if (status === 409) return null
      if (status !== 200) throw new Error(String(status))
      return data.updatedAt
    },
  }
}

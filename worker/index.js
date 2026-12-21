// Password Vault Sync Worker
// Deploy to Cloudflare Workers with a D1 database binding named DB
// Environment variable ALLOWED_ORIGIN restricts CORS (defaults to '*' for dev)

function getCorsHeaders(request, env) {
  const allowedOrigin = (env.ALLOWED_ORIGIN || '*').trim()
  const requestOrigin = request.headers.get('Origin') || ''

  // Wildcard — allow everything
  if (allowedOrigin === '*') {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    }
  }

  // Check if request origin is in the comma-separated allow list
  const allowed = allowedOrigin.split(',').map(o => o.trim())
  if (allowed.includes(requestOrigin)) {
    return {
      'Access-Control-Allow-Origin': requestOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    }
  }

  // Origin not allowed — but still return CORS headers to avoid opaque errors
  // Just don't include Access-Control-Allow-Origin so browser blocks it cleanly
  return null
}

function respond(data, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders },
  })
}

async function hashPassword(password, salt) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
    key, 256
  )
  let out = ''
  for (const b of new Uint8Array(bits)) out += String.fromCharCode(b)
  return btoa(out)
}

function makeToken() {
  let out = ''
  for (const b of crypto.getRandomValues(new Uint8Array(32))) out += String.fromCharCode(b)
  return btoa(out)
}

// Only a hash is stored, so the sessions table cannot be used to sign in.
async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return 'sha256:' + btoa(String.fromCharCode(...new Uint8Array(digest)))
}

async function createSession(db, userId) {
  const token = makeToken()
  const expiresAt = new Date(Date.now() + SESSION_DURATION_DAYS * 24 * 60 * 60 * 1000).toISOString()
  await db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').bind(await hashToken(token), userId, expiresAt).run()
  return token
}

function isSameHash(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// The vault must look like this app's encrypted format, which also stops a
// client from ever storing a plaintext vault by mistake.
function isEncryptedVault(blob) {
  try {
    const parsed = JSON.parse(blob)
    return ['salt', 'iv', 'data'].every((key) => typeof parsed[key] === 'string' && parsed[key]) && !('items' in parsed)
  } catch { return false }
}

async function getUserId(db, authHeader) {
  if (!authHeader?.startsWith('Bearer ')) return null
  const token = authHeader.slice(7)
  // A value from the table must not work as a token itself.
  if (token.startsWith('sha256:')) return null
  const now = new Date().toISOString()
  // Sessions from before tokens were hashed stay valid until they expire.
  const row = await db.prepare('SELECT user_id FROM sessions WHERE token IN (?, ?) AND expires_at > ?').bind(await hashToken(token), token, now).first()
  return row?.user_id ?? null
}

// Simple in-memory rate limiter (per-isolate, resets on cold start)
// For production, use Cloudflare Rate Limiting rules or Durable Objects
const rateLimitMap = new Map()
const RATE_LIMIT_WINDOW_MS = 60_000 // 1 minute
const RATE_LIMIT_MAX_ATTEMPTS = 10  // max attempts per IP per window

function isRateLimited(ip) {
  const now = Date.now()
  const entry = rateLimitMap.get(ip)
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(ip, { windowStart: now, count: 1 })
    return false
  }
  entry.count += 1
  if (entry.count > RATE_LIMIT_MAX_ATTEMPTS) return true
  return false
}

// Session configuration
const SESSION_DURATION_DAYS = 30 // Reduced from 90 to 30 days

export default {
  async fetch(request, env) {
    const cors = getCorsHeaders(request, env)

    // Block requests from disallowed origins
    if (cors === null) {
      return new Response('Forbidden', { status: 403 })
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors })
    }

    const { pathname } = new URL(request.url)
    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown'

    // POST /api/register
    if (pathname === '/api/register' && request.method === 'POST') {
      if (isRateLimited(clientIp)) {
        return respond({ error: 'Too many requests. Try again later.' }, 429, cors)
      }

      let body
      try { body = await request.json() }
      catch { return respond({ error: 'Invalid JSON' }, 400, cors) }

      const { username, password } = body
      if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
        return respond({ error: 'Username and password are required' }, 400, cors)
      }
      if (username.length < 3 || username.length > 64) {
        return respond({ error: 'Username must be 3-64 characters' }, 400, cors)
      }
      if (password.length < 8 || password.length > 128) {
        return respond({ error: 'Password must be 8-128 characters' }, 400, cors)
      }
      // Sanitize username: only allow alphanumeric, dash, underscore
      if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
        return respond({ error: 'Username can only contain letters, numbers, dashes, and underscores' }, 400, cors)
      }

      const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()
      if (exists) return respond({ error: 'Username already taken' }, 409, cors)

      const salt = crypto.randomUUID()
      const hash = await hashPassword(password, salt + username)
      const userId = crypto.randomUUID()
      await env.DB.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)')
        .bind(userId, username, `${salt}:${hash}`, new Date().toISOString()).run()

      return respond({ token: await createSession(env.DB, userId) }, 201, cors)
    }

    // POST /api/login
    if (pathname === '/api/login' && request.method === 'POST') {
      if (isRateLimited(clientIp)) {
        return respond({ error: 'Too many requests. Try again later.' }, 429, cors)
      }

      let body
      try { body = await request.json() }
      catch { return respond({ error: 'Invalid JSON' }, 400, cors) }

      const { username, password } = body
      if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
        return respond({ error: 'Invalid credentials' }, 401, cors)
      }

      const user = await env.DB.prepare('SELECT id, password_hash FROM users WHERE username = ?').bind(username).first()
      // Does the same work for an unknown username, so timing does not reveal which exist.
      const [salt] = (user?.password_hash ?? 'unknown:').split(':')
      const hash = await hashPassword(password, salt + username)
      if (!user || !isSameHash(user.password_hash, `${salt}:${hash}`)) return respond({ error: 'Invalid credentials' }, 401, cors)

      // Clean up expired sessions for this user (housekeeping)
      const now = new Date().toISOString()
      await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at < ?').bind(user.id, now).run()

      return respond({ token: await createSession(env.DB, user.id) }, 200, cors)
    }

    // POST /api/logout
    if (pathname === '/api/logout' && request.method === 'POST') {
      const authHeader = request.headers.get('Authorization')
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7)
        await env.DB.prepare('DELETE FROM sessions WHERE token IN (?, ?)').bind(await hashToken(token), token).run()
      }
      return respond({ ok: true }, 200, cors)
    }

    // GET /api/vault
    if (pathname === '/api/vault' && request.method === 'GET') {
      const userId = await getUserId(env.DB, request.headers.get('Authorization'))
      if (!userId) return respond({ error: 'Unauthorized' }, 401, cors)
      const vault = await env.DB.prepare('SELECT encrypted_blob, updated_at FROM vaults WHERE user_id = ?').bind(userId).first()
      // Clients only write to a server that says it checks versions.
      return respond({ blob: vault?.encrypted_blob ?? null, updatedAt: vault?.updated_at ?? null, conditionalWrites: true }, 200, cors)
    }

    // PUT /api/vault
    if (pathname === '/api/vault' && request.method === 'PUT') {
      const userId = await getUserId(env.DB, request.headers.get('Authorization'))
      if (!userId) return respond({ error: 'Unauthorized' }, 401, cors)

      let body
      try { body = await request.json() }
      catch { return respond({ error: 'Invalid JSON' }, 400, cors) }

      const { blob, expectedUpdatedAt: expected } = body ?? {}
      if (!blob || typeof blob !== 'string') return respond({ error: 'Missing or invalid blob' }, 400, cors)

      // Enforce a reasonable size limit (5MB encrypted vault)
      if (blob.length > 5 * 1024 * 1024) {
        return respond({ error: 'Vault blob exceeds maximum size (5MB)' }, 413, cors)
      }

      if (!isEncryptedVault(blob)) return respond({ error: 'Not an encrypted vault' }, 400, cors)
      // The client must name the version it is replacing, or null for a first save.
      // Without that, a device with an old copy could erase newer changes.
      if (expected !== null && typeof expected !== 'string') {
        return respond({ error: 'Update the app to sync' }, 428, cors)
      }

      // One conditional statement, so of two simultaneous saves only one succeeds.
      // Versions always increase, even within a millisecond or if the clock steps back.
      const updatedAt = new Date(Math.max(Date.now(), expected ? (Date.parse(expected) || 0) + 1 : 0)).toISOString()
      const result = expected === null
        ? await env.DB.prepare('INSERT INTO vaults (user_id, encrypted_blob, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO NOTHING').bind(userId, blob, updatedAt).run()
        : await env.DB.prepare('UPDATE vaults SET encrypted_blob = ?, updated_at = ? WHERE user_id = ? AND updated_at = ?').bind(blob, updatedAt, userId, expected).run()
      if (result.meta.changes !== 1) return respond({ error: 'The vault changed on another device' }, 409, cors)
      return respond({ ok: true, updatedAt }, 200, cors)
    }

    return respond({ error: 'Not found' }, 404, cors)
  },
}

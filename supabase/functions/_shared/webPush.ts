// Web Push for browsers: VAPID (RFC 8292) plus aes128gcm payload encryption (RFC 8291).
// Expo's push service does not deliver to browsers, so web devices are sent to directly.
import type { PushMessage, PushTicketResult } from './contracts.ts'

type Bytes = Uint8Array<ArrayBuffer>

export type WebPushSubscription = { endpoint: string; p256dh: Bytes; auth: Bytes }

// A device's push_token holds either an Expo token or, for web, this JSON text.
export const MAX_WEB_PUSH_TOKEN_LENGTH = 2048
export const isWebPushToken = (token: string) => token.startsWith('{')

// The endpoint comes from the client and the server posts to it, so only the push
// services browsers really use are allowed.
const PUSH_HOSTS = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
]

const RECORD_SIZE = 4096
// RFC 8291 caps the whole message at 4096 bytes: an 86 byte header, the payload, a 1 byte
// delimiter and a 16 byte tag.
const MAX_PLAINTEXT = RECORD_SIZE - 86 - 17
// Sized so a few hundred slow sends still finish inside the function time limit.
const SEND_CONCURRENCY = 20
const SEND_TIMEOUT_MS = 5_000
const DEFAULT_TTL_SECONDS = 24 * 60 * 60
const JWT_LIFETIME_SECONDS = 12 * 60 * 60

const encoder = new TextEncoder()

export function fromBase64Url(text: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) return null
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''))
    return Uint8Array.from(binary, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

export function toBase64Url(bytes: Bytes): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function concat(...parts: Bytes[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

function allowedHost(host: string): boolean {
  return PUSH_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) : host === h))
}

export function parseWebPushSubscription(token: string): WebPushSubscription | null {
  if (!isWebPushToken(token) || token.length > MAX_WEB_PUSH_TOKEN_LENGTH) return null
  let value: unknown
  try {
    value = JSON.parse(token)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const { endpoint, keys } = value as { endpoint?: unknown; keys?: unknown }
  if (typeof endpoint !== 'string' || typeof keys !== 'object' || keys === null) return null
  const { p256dh, auth } = keys as { p256dh?: unknown; auth?: unknown }
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null

  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username !== '' || url.password !== '') {
    return null
  }
  if (!allowedHost(url.hostname.toLowerCase())) return null

  const publicKey = fromBase64Url(p256dh)
  const secret = fromBase64Url(auth)
  // An uncompressed P-256 point and a 16 byte secret.
  if (!publicKey || publicKey.length !== 65 || publicKey[0] !== 4) return null
  if (!secret || secret.length !== 16) return null
  return { endpoint: url.href, p256dh: publicKey, auth: secret }
}

async function hkdf(
  salt: Bytes,
  ikm: Bytes,
  info: Bytes,
  length: number,
): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    length * 8,
  )
  return new Uint8Array(bits)
}

// salt and serverKeys are fixed only by the RFC 8291 test; real sends make fresh ones.
export async function encryptPayload(
  subscription: Pick<WebPushSubscription, 'p256dh' | 'auth'>,
  plaintext: Bytes,
  fixed?: { salt: Bytes; serverKeys: CryptoKeyPair },
): Promise<Bytes> {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('push payload is too large')

  const serverKeys = fixed?.serverKeys ?? await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  )
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey('raw', serverKeys.publicKey))
  const clientPublic = await crypto.subtle.importKey(
    'raw',
    subscription.p256dh,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: clientPublic }, serverKeys.privateKey, 256),
  )

  const keyInfo = concat(encoder.encode('WebPush: info\0'), subscription.p256dh, serverPublic)
  const ikm = await hkdf(subscription.auth, shared, keyInfo, 32)
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // 0x02 marks the last (and only) record.
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce },
      aesKey,
      concat(plaintext, Uint8Array.of(2)),
    ),
  )

  const header = new Uint8Array(21)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = serverPublic.length
  return concat(header, serverPublic, ciphertext)
}

type Vapid = { publicKey: string; privateKey: CryptoKey; subject: string }

let cachedVapid: { source: string; vapid: Vapid | null } | null = null

async function loadVapid(): Promise<Vapid | null> {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
  const subject = Deno.env.get('VAPID_SUBJECT') ?? ''
  const source = `${publicKey}|${privateKey}|${subject}`
  if (cachedVapid?.source === source) return cachedVapid.vapid

  let vapid: Vapid | null = null
  const point = fromBase64Url(publicKey)
  const scalar = fromBase64Url(privateKey)
  const subjectOk = subject.startsWith('https://') || subject.startsWith('mailto:')
  if (point?.length === 65 && point[0] === 4 && scalar?.length === 32 && subjectOk) {
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        {
          kty: 'EC',
          crv: 'P-256',
          x: toBase64Url(point.slice(1, 33)),
          y: toBase64Url(point.slice(33)),
          d: toBase64Url(scalar),
        },
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      )
      vapid = { publicKey: toBase64Url(point), privateKey: key, subject }
    } catch {
      vapid = null
    }
  }
  if (!vapid) console.error('web push is not configured: check the three VAPID secrets')
  cachedVapid = { source, vapid }
  return vapid
}

export async function vapidAuthorization(vapid: Vapid, endpoint: string, nowMs: number): Promise<string> {
  const part = (value: unknown) => toBase64Url(encoder.encode(JSON.stringify(value)))
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${
    part({
      aud: new URL(endpoint).origin,
      exp: Math.floor(nowMs / 1000) + JWT_LIFETIME_SECONDS,
      sub: vapid.subject,
    })
  }`
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      vapid.privateKey,
      encoder.encode(unsigned),
    ),
  )
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${vapid.publicKey}`
}

const failure = (message: string, error: string | null): PushTicketResult => ({
  status: 'error',
  message,
  error,
})

// Browsers show no action buttons on iPhone, so the nudge asks the poster to open the post.
function payloadFor(message: PushMessage): Bytes {
  const body = message.data.type === 'nudge'
    ? 'Open your post to say if it is still there.'
    : message.body
  return encoder.encode(JSON.stringify({ title: message.title, body, data: message.data }))
}

async function sendOne(vapid: Vapid, message: PushMessage): Promise<PushTicketResult> {
  const subscription = parseWebPushSubscription(message.to)
  // A stored subscription that no longer parses can never be delivered to.
  if (!subscription) return failure('web push subscription is not valid', 'DeviceNotRegistered')

  let body: Bytes
  let authorization: string
  try {
    body = await encryptPayload(subscription, payloadFor(message))
    authorization = await vapidAuthorization(vapid, subscription.endpoint, Date.now())
  } catch (e) {
    // A key the browser gave us that cannot be used will not start working later.
    return failure(e instanceof Error ? e.message : String(e), 'WebPushRejected')
  }

  let res: Response
  try {
    res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        'authorization': authorization,
        'content-encoding': 'aes128gcm',
        'content-type': 'application/octet-stream',
        'ttl': String(message.ttl ?? DEFAULT_TTL_SECONDS),
        'urgency': message.data.type === 'new_post' ? 'high' : 'normal',
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
  } catch {
    // error stays null: a network failure is worth another try. The error text is not kept
    // because it can contain the subscription endpoint.
    return failure('network error or timeout', null)
  }
  await res.body?.cancel().catch(() => {})

  // Web Push has no receipts, so there is no ticket id to check later.
  if (res.ok) return { status: 'ok', id: null }
  const status = `push service responded with HTTP ${res.status}`
  if (res.status === 404 || res.status === 410) return failure(status, 'DeviceNotRegistered')
  if (res.status === 429 || res.status >= 500) return failure(status, null)
  return failure(status, 'WebPushRejected')
}

export async function sendWebPush(messages: PushMessage[]): Promise<PushTicketResult[]> {
  if (messages.length === 0) return []
  const vapid = await loadVapid()
  // error stays null so nudges are retried once the secrets are fixed.
  if (!vapid) return messages.map(() => failure('web push is not configured', null))

  const results = new Array<PushTicketResult>(messages.length)
  let next = 0
  const worker = async () => {
    while (next < messages.length) {
      const i = next++
      results[i] = await sendOne(vapid, messages[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(SEND_CONCURRENCY, messages.length) }, worker))
  return results
}

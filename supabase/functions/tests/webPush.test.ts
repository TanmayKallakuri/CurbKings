import { assert, assertEquals } from 'jsr:@std/assert@1'
import type { PushMessage } from '../_shared/contracts.ts'
import { isGoneWebSubscription, sendPush } from '../_shared/push.ts'
import {
  encryptPayload,
  fromBase64Url,
  parseWebPushSubscription,
  toBase64Url,
} from '../_shared/webPush.ts'

type Bytes = Uint8Array<ArrayBuffer>

const b64 = (text: string) => fromBase64Url(text)!

// RFC 8291, section 5 and appendix A.
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  serverPublic:
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  serverPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  clientPublic:
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  clientPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  message: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
    'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
    'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

function jwk(publicKey: string, privateKey: string): JsonWebKey {
  const point = b64(publicKey)
  return {
    kty: 'EC',
    crv: 'P-256',
    x: toBase64Url(point.slice(1, 33)),
    y: toBase64Url(point.slice(33)),
    d: privateKey,
  }
}

async function ecdhPair(publicKey: string, privateKey: string): Promise<CryptoKeyPair> {
  const curve = { name: 'ECDH', namedCurve: 'P-256' }
  return {
    privateKey: await crypto.subtle.importKey('jwk', jwk(publicKey, privateKey), curve, true, [
      'deriveBits',
    ]),
    publicKey: await crypto.subtle.importKey('raw', b64(publicKey), curve, true, []),
  }
}

Deno.test('encryptPayload reproduces the RFC 8291 example', async () => {
  const out = await encryptPayload(
    { p256dh: b64(RFC.clientPublic), auth: b64(RFC.auth) },
    b64(RFC.plaintext),
    { salt: b64(RFC.salt), serverKeys: await ecdhPair(RFC.serverPublic, RFC.serverPrivate) },
  )
  assertEquals(toBase64Url(out), RFC.message)
})

Deno.test('encryptPayload uses a fresh salt and key for each message', async () => {
  const subscription = { p256dh: b64(RFC.clientPublic), auth: b64(RFC.auth) }
  const a = await encryptPayload(subscription, b64(RFC.plaintext))
  const b = await encryptPayload(subscription, b64(RFC.plaintext))
  assert(toBase64Url(a) !== toBase64Url(b))
  assertEquals(a.length, b.length)
})

const subscription = (endpoint: string, keys?: Partial<{ p256dh: string; auth: string }>) =>
  JSON.stringify({
    endpoint,
    keys: { p256dh: RFC.clientPublic, auth: RFC.auth, ...keys },
  })

Deno.test('parseWebPushSubscription accepts the push services browsers use', () => {
  for (
    const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://web.push.apple.com/QGk3',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-by3p.notify.windows.com/w/?token=abc',
    ]
  ) {
    assertEquals(parseWebPushSubscription(subscription(endpoint))?.endpoint, endpoint)
  }
})

Deno.test('parseWebPushSubscription rejects anything else', () => {
  const rejected = [
    'ExponentPushToken[x]',
    '{',
    '{}',
    '[]',
    subscription('http://fcm.googleapis.com/fcm/send/abc'),
    subscription('https://fcm.googleapis.com:8443/fcm/send/abc'),
    subscription('https://user@fcm.googleapis.com/fcm/send/abc'),
    subscription('https://example.com/push'),
    subscription('https://fcm.googleapis.com.example.com/push'),
    subscription('https://evilpush.apple.com/x'),
    subscription('https://localhost/x'),
    subscription('https://169.254.169.254/latest/meta-data'),
    subscription('not a url'),
    subscription('https://fcm.googleapis.com/a', { p256dh: 'AAAA' }),
    subscription('https://fcm.googleapis.com/a', { p256dh: RFC.clientPublic.replace(/^B/, 'C') }),
    subscription('https://fcm.googleapis.com/a', { auth: 'AAAA' }),
    subscription('https://fcm.googleapis.com/a', { auth: '****' }),
    subscription(`https://fcm.googleapis.com/${'a'.repeat(2100)}`),
  ]
  for (const token of rejected) assertEquals(parseWebPushSubscription(token), null, token)
})

type Call = { url: string; init: RequestInit }

function stubFetch(handler: (call: Call) => Response) {
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init: init ?? {} }
    calls.push(call)
    return Promise.resolve(handler(call))
  }
  return { calls, restore: () => (globalThis.fetch = original) }
}

async function withVapid(run: (publicKey: CryptoKey) => Promise<void>) {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])
  const publicKey = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  Deno.env.set('VAPID_PUBLIC_KEY', toBase64Url(publicKey))
  Deno.env.set('VAPID_PRIVATE_KEY', privateJwk.d!)
  Deno.env.set('VAPID_SUBJECT', 'https://example.org/curb')
  try {
    await run(pair.publicKey)
  } finally {
    for (const name of ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT']) {
      Deno.env.delete(name)
    }
  }
}

const message = (to: string, type: 'new_post' | 'nudge' = 'new_post'): PushMessage => ({
  to,
  title: 'Free couch nearby',
  body: 'About 0.3 mi away. Tap to see it.',
  data: { type, postId: 'post-1' },
  channelId: 'alerts',
  ttl: 3600,
})

const WEB_A = subscription('https://fcm.googleapis.com/fcm/send/a')
const WEB_B = subscription('https://web.push.apple.com/b')

Deno.test('sendPush routes browsers and phones separately and keeps order', async () => {
  const stub = stubFetch((call) =>
    call.url.startsWith('https://exp.host/')
      ? Response.json({ data: [{ status: 'ok', id: 'expo-1' }, { status: 'ok', id: 'expo-2' }] })
      : new Response(null, { status: 201 })
  )
  try {
    await withVapid(async () => {
      const results = await sendPush([
        message('ExponentPushToken[1]'),
        message(WEB_A),
        message('ExponentPushToken[2]'),
        message(WEB_B),
      ])
      assertEquals(results, [
        { status: 'ok', id: 'expo-1' },
        { status: 'ok', id: null },
        { status: 'ok', id: 'expo-2' },
        { status: 'ok', id: null },
      ])
      const urls = stub.calls.map((c) => c.url).sort()
      assertEquals(urls, [
        'https://exp.host/--/api/v2/push/send',
        'https://fcm.googleapis.com/fcm/send/a',
        'https://web.push.apple.com/b',
      ])
    })
  } finally {
    stub.restore()
  }
})

Deno.test('a web push request is signed for its push service and encrypted', async () => {
  const stub = stubFetch(() => new Response(null, { status: 201 }))
  try {
    await withVapid(async (publicKey) => {
      await sendPush([message(WEB_A)])
      const { init } = stub.calls[0]
      const headers = init.headers as Record<string, string>
      assertEquals(init.method, 'POST')
      assertEquals(init.redirect, 'error')
      assertEquals(headers['content-encoding'], 'aes128gcm')
      assertEquals(headers['ttl'], '3600')
      assertEquals(headers['urgency'], 'high')

      const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(headers['authorization'])
      assert(match, 'authorization header shape')
      const [, head, claims, signature, key] = match
      assertEquals(key, Deno.env.get('VAPID_PUBLIC_KEY'))
      assertEquals(JSON.parse(new TextDecoder().decode(b64(head))), { typ: 'JWT', alg: 'ES256' })
      const parsed = JSON.parse(new TextDecoder().decode(b64(claims)))
      assertEquals(parsed.aud, 'https://fcm.googleapis.com')
      assertEquals(parsed.sub, 'https://example.org/curb')
      const now = Math.floor(Date.now() / 1000)
      assert(parsed.exp > now && parsed.exp <= now + 24 * 60 * 60, 'exp within 24 hours')
      assert(
        await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          publicKey,
          b64(signature),
          new TextEncoder().encode(`${head}.${claims}`),
        ),
        'signature verifies',
      )

      // The body decrypts with the browser's private key to the JSON the service worker reads.
      const body = init.body as Bytes
      const text = await decrypt(body)
      assertEquals(JSON.parse(text), {
        title: 'Free couch nearby',
        body: 'About 0.3 mi away. Tap to see it.',
        data: { type: 'new_post', postId: 'post-1' },
      })
    })
  } finally {
    stub.restore()
  }
})

Deno.test('a web nudge asks the poster to open the post', async () => {
  const stub = stubFetch(() => new Response(null, { status: 201 }))
  try {
    await withVapid(async () => {
      await sendPush([message(WEB_A, 'nudge')])
      const { init } = stub.calls[0]
      assertEquals((init.headers as Record<string, string>)['urgency'], 'normal')
      assertEquals(
        JSON.parse(await decrypt(init.body as Bytes)).body,
        'Open your post to say if it is still there.',
      )
    })
  } finally {
    stub.restore()
  }
})

Deno.test('web push results follow the push service status', async () => {
  const cases: [number, string | null][] = [
    [404, 'DeviceNotRegistered'],
    [410, 'DeviceNotRegistered'],
    [429, null],
    [503, null],
    [400, 'WebPushRejected'],
    [403, 'WebPushRejected'],
    [413, 'WebPushRejected'],
  ]
  for (const [status, error] of cases) {
    const stub = stubFetch(() => new Response(null, { status }))
    try {
      await withVapid(async () => {
        const [result] = await sendPush([message(WEB_A)])
        assertEquals(result, {
          status: 'error',
          message: `push service responded with HTTP ${status}`,
          error,
        })
        assertEquals(isGoneWebSubscription(WEB_A, result), error === 'DeviceNotRegistered')
      })
    } finally {
      stub.restore()
    }
  }
})

Deno.test('a network failure on web push can be retried', async () => {
  const stub = stubFetch(() => {
    throw new Error('connection reset')
  })
  try {
    await withVapid(async () => {
      const [result] = await sendPush([message(WEB_A)])
      assertEquals(result, { status: 'error', message: 'network error or timeout', error: null })
    })
  } finally {
    stub.restore()
  }
})

Deno.test('web push without VAPID secrets fails without calling out', async () => {
  const stub = stubFetch(() => new Response(null, { status: 201 }))
  try {
    const [result] = await sendPush([message(WEB_A)])
    assertEquals(result, {
      status: 'error',
      message: 'web push is not configured',
      error: null,
    })
    assertEquals(stub.calls.length, 0)
  } finally {
    stub.restore()
  }
})

Deno.test('an Expo DeviceNotRegistered ticket is not treated as a gone web subscription', () => {
  const ticket = { status: 'error', message: 'x', error: 'DeviceNotRegistered' } as const
  assertEquals(isGoneWebSubscription('ExponentPushToken[1]', ticket), false)
  assertEquals(isGoneWebSubscription(WEB_A, { status: 'ok', id: null }), false)
})

// Receiver side of RFC 8291, written apart from the sender so the two can disagree.
async function decrypt(message: Bytes): Promise<string> {
  const salt = message.slice(0, 16)
  const keyLength = message[20]
  const serverPublic = message.slice(21, 21 + keyLength)
  const ciphertext = message.slice(21 + keyLength)
  const client = await ecdhPair(RFC.clientPublic, RFC.clientPrivate)
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'ECDH',
        public: await crypto.subtle.importKey(
          'raw',
          serverPublic,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          [],
        ),
      },
      client.privateKey,
      256,
    ),
  )
  const derive = async (saltBytes: Bytes, ikm: Bytes, info: Bytes, n: number) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt: saltBytes, info },
        await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
        n * 8,
      ),
    )
  const text = (s: string) => new TextEncoder().encode(s)
  const info = new Uint8Array([...text('WebPush: info\0'), ...b64(RFC.clientPublic), ...serverPublic])
  const ikm = await derive(b64(RFC.auth), shared, info, 32)
  const cek = await derive(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await derive(salt, ikm, text('Content-Encoding: nonce\0'), 12)
  const plain = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce },
      await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']),
      ciphertext,
    ),
  )
  assertEquals(plain[plain.length - 1], 2)
  return new TextDecoder().decode(plain.slice(0, -1))
}

import { assert, assertEquals, assertMatch, assertRejects } from 'jsr:@std/assert@1'
import { exportPKCS8, generateKeyPair } from 'npm:jose@6'
import { hmacSha256Hex, sha256Hex, verifyAttestation } from '../_shared/attestation.ts'

type Call = { url: string; body: string }

async function withFetch(
  handler: (call: Call) => Response,
  run: (calls: Call[]) => Promise<void>,
) {
  const original = globalThis.fetch
  const calls: Call[] = []
  globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), body: String(init?.body ?? '') }
    calls.push(call)
    return Promise.resolve(handler(call))
  }
  try {
    await run(calls)
  } finally {
    globalThis.fetch = original
  }
}

async function setAppleEnv() {
  const { privateKey } = await generateKeyPair('ES256', { extractable: true })
  Deno.env.set('APPLE_DEVICECHECK_PRIVATE_KEY', await exportPKCS8(privateKey))
  Deno.env.set('APPLE_DEVICECHECK_KEY_ID', 'ABC123DEFG')
  Deno.env.set('APPLE_TEAM_ID', 'TEAM987654')
  Deno.env.set('APPLE_DEVICECHECK_ENV', 'development')
}

async function setAndroidEnv() {
  const { privateKey } = await generateKeyPair('RS256', { extractable: true })
  Deno.env.set(
    'GOOGLE_SERVICE_ACCOUNT_JSON',
    JSON.stringify({
      client_email: 'curb@example.iam.gserviceaccount.com',
      private_key: await exportPKCS8(privateKey),
    }),
  )
  Deno.env.set('ANDROID_PACKAGE_NAME', 'app.curb.berkeley')
  Deno.env.set('DEVICE_HASH_PEPPER', 'test-pepper')
}

const ios = (token: string) => ({ platform: 'ios' as const, deviceCheckToken: token })
const thisMonth = new Date().toISOString().slice(0, 7)

Deno.test('iOS pending ban writes bit0 with the one token and skips the query', async () => {
  await setAppleEnv()
  await withFetch(() => new Response('', { status: 200 }), async (calls) => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: ios('dGVzdA=='),
      device: { devicecheck_pending_ban: true },
    })
    assertEquals(result.ok, true)
    assertEquals(result.iosBanWritten, true)
    assertEquals(calls.length, 1)
    assertEquals(calls[0].url, 'https://api.development.devicecheck.apple.com/v1/update_two_bits')
    const body = JSON.parse(calls[0].body)
    assertEquals(body.device_token, 'dGVzdA==')
    assertEquals(body.bit0, true)
    assertEquals('bit1' in body, false)
    assert(typeof body.transaction_id === 'string' && body.transaction_id.length > 0)
    assert(typeof body.timestamp === 'number' && Math.abs(body.timestamp - Date.now()) < 5000)
  })
})

Deno.test('iOS register queries the bits once and flags a recent bit0 as banned', async () => {
  await setAppleEnv()
  const reply = JSON.stringify({ bit0: true, bit1: false, last_update_time: thisMonth })
  await withFetch(() => new Response(reply, { status: 200 }), async (calls) => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: ios('dGVzdA=='),
      device: { devicecheck_pending_ban: false },
    })
    assertEquals(result, {
      ok: true,
      platform: 'ios',
      reason: null,
      hardwareHash: null,
      iosBanned: true,
      iosBanWritten: false,
    })
    assertEquals(calls.map((c) => c.url), [
      'https://api.development.devicecheck.apple.com/v1/query_two_bits',
    ])
  })
})

Deno.test('iOS register with no bit state is not banned', async () => {
  await setAppleEnv()
  await withFetch(() => new Response('Failed to find bit state', { status: 200 }), async () => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: ios('dGVzdA=='),
      device: null,
    })
    assertEquals(result.ok, true)
    assertEquals(result.iosBanned, false)
  })
})

Deno.test('iOS create-post validates the token once against production', async () => {
  await setAppleEnv()
  Deno.env.set('APPLE_DEVICECHECK_ENV', 'production')
  await withFetch(() => new Response('', { status: 200 }), async (calls) => {
    const result = await verifyAttestation({
      action: 'create-post',
      parts: ['user-1', 'user-1/p.jpg', '2026-12-06T18:00:00.000Z'],
      attestation: ios('dGVzdA=='),
      device: { devicecheck_pending_ban: false },
    })
    assertEquals(result.ok, true)
    assertEquals(calls.map((c) => c.url), [
      'https://api.devicecheck.apple.com/v1/validate_device_token',
    ])
  })
})

Deno.test('iOS rejected token returns ok false without throwing or echoing the token', async () => {
  await setAppleEnv()
  await withFetch(() => new Response('Missing or badly formatted device token payload', {
    status: 400,
  }), async () => {
    const result = await verifyAttestation({
      action: 'create-post',
      parts: ['user-1'],
      attestation: ios('c2VjcmV0LXRva2Vu'),
      device: null,
    })
    assertEquals(result.ok, false)
    assertMatch(result.reason ?? '', /^devicecheck_error: .*HTTP 400/)
    assertEquals(result.reason?.includes('c2VjcmV0LXRva2Vu'), false)
  })
})

Deno.test('iOS empty token (simulator) fails without calling Apple', async () => {
  await setAppleEnv()
  await withFetch(() => new Response('', { status: 200 }), async (calls) => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: ios(''),
      device: { devicecheck_pending_ban: true },
    })
    assertEquals(result.ok, false)
    assertEquals(result.reason, 'missing_devicecheck_token')
    assertEquals(result.iosBanWritten, false)
    assertEquals(calls.length, 0)
  })
})

Deno.test('missing Apple secrets throw', async () => {
  await setAppleEnv()
  Deno.env.delete('APPLE_TEAM_ID')
  await assertRejects(
    () =>
      verifyAttestation({
        action: 'register',
        parts: ['user-1'],
        attestation: ios('dGVzdA=='),
        device: null,
      }),
    Error,
    'APPLE_TEAM_ID',
  )
})

Deno.test('Android good verdict passes and returns the peppered androidId hash', async () => {
  await setAndroidEnv()
  const expectedHash = await sha256Hex('register|user-1')
  await withFetch((call) => {
    if (call.url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'google-access', expires_in: 3600 })
    }
    return Response.json({
      tokenPayloadExternal: {
        requestDetails: {
          requestPackageName: 'app.curb.berkeley',
          requestHash: expectedHash,
          timestampMillis: String(Date.now() - 1000),
        },
        appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
        deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
      },
    })
  }, async (calls) => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: { platform: 'android', integrityToken: 'integrity-token', androidId: 'dd96dec43fb81c97' },
      device: null,
    })
    assertEquals(result.ok, true)
    assertEquals(result.reason, null)
    assertEquals(result.hardwareHash, await hmacSha256Hex('test-pepper', 'dd96dec43fb81c97'))
    assertEquals(calls.map((c) => c.url), [
      'https://oauth2.googleapis.com/token',
      'https://playintegrity.googleapis.com/v1/app.curb.berkeley:decodeIntegrityToken',
    ])
    assertEquals(JSON.parse(calls[1].body), { integrityToken: 'integrity-token' })
  })
})

Deno.test('Android hash mismatch fails but still returns the hardware hash', async () => {
  await setAndroidEnv()
  await withFetch((call) => {
    if (call.url.startsWith('https://oauth2.googleapis.com/')) {
      return Response.json({ access_token: 'google-access', expires_in: 3600 })
    }
    return Response.json({
      tokenPayloadExternal: {
        requestDetails: {
          requestPackageName: 'app.curb.berkeley',
          requestHash: 'f'.repeat(64),
          timestampMillis: String(Date.now()),
        },
        appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED' },
        deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
      },
    })
  }, async () => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: { platform: 'android', integrityToken: 'integrity-token', androidId: 'abc' },
      device: null,
    })
    assertEquals(result.ok, false)
    assertEquals(result.reason, 'request_hash_mismatch')
    assertMatch(result.hardwareHash ?? '', /^[0-9a-f]{64}$/)
  })
})

Deno.test('Android decode HTTP error returns ok false', async () => {
  await setAndroidEnv()
  await withFetch((call) => {
    if (call.url.startsWith('https://oauth2.googleapis.com/')) {
      return Response.json({ access_token: 'google-access', expires_in: 3600 })
    }
    return new Response('{"error":{"code":400}}', { status: 400 })
  }, async () => {
    const result = await verifyAttestation({
      action: 'create-post',
      parts: ['user-1'],
      attestation: { platform: 'android', integrityToken: 'bad', androidId: 'abc' },
      device: null,
    })
    assertEquals(result.ok, false)
    assertMatch(result.reason ?? '', /^play_integrity_error: .*HTTP 400/)
  })
})

Deno.test('Android empty token (emulator) fails without calling Google', async () => {
  await setAndroidEnv()
  await withFetch(() => new Response('', { status: 500 }), async (calls) => {
    const result = await verifyAttestation({
      action: 'register',
      parts: ['user-1'],
      attestation: { platform: 'android', integrityToken: '', androidId: 'abc' },
      device: null,
    })
    assertEquals(result.ok, false)
    assertEquals(result.reason, 'missing_integrity_token')
    assert(result.hardwareHash !== null)
    assertEquals(calls.length, 0)
  })
})

Deno.test('missing Android pepper throws', async () => {
  await setAndroidEnv()
  Deno.env.delete('DEVICE_HASH_PEPPER')
  await assertRejects(
    () =>
      verifyAttestation({
        action: 'register',
        parts: ['user-1'],
        attestation: { platform: 'android', integrityToken: 'x', androidId: 'abc' },
        device: null,
      }),
    Error,
    'DEVICE_HASH_PEPPER',
  )
})

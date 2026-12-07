import { assertEquals } from 'jsr:@std/assert@1'
import { checkVerdict, type IntegrityPayload } from '../_shared/playIntegrity.ts'

const PACKAGE = 'app.curb.berkeley'
const HASH = 'a'.repeat(64)
const now = new Date('2026-12-06T18:00:00.000Z')

Deno.env.set('ANDROID_PACKAGE_NAME', PACKAGE)

function payload(over: {
  packageName?: string
  hash?: string
  timestampMillis?: string | number
  app?: string
  device?: string[]
} = {}): IntegrityPayload {
  return {
    requestDetails: {
      requestPackageName: over.packageName ?? PACKAGE,
      requestHash: over.hash ?? HASH,
      timestampMillis: over.timestampMillis ?? String(now.getTime() - 20_000),
    },
    appIntegrity: { appRecognitionVerdict: over.app ?? 'PLAY_RECOGNIZED' },
    deviceIntegrity: { deviceRecognitionVerdict: over.device ?? ['MEETS_DEVICE_INTEGRITY'] },
  }
}

Deno.test('a good verdict passes', () => {
  assertEquals(checkVerdict(payload(), HASH, now), null)
})

Deno.test('a numeric timestampMillis is accepted', () => {
  assertEquals(checkVerdict(payload({ timestampMillis: now.getTime() - 1000 }), HASH, now), null)
})

Deno.test('extra device labels still pass when MEETS_DEVICE_INTEGRITY is present', () => {
  const device = ['MEETS_BASIC_INTEGRITY', 'MEETS_DEVICE_INTEGRITY', 'MEETS_STRONG_INTEGRITY']
  assertEquals(checkVerdict(payload({ device }), HASH, now), null)
})

Deno.test('wrong package name fails', () => {
  assertEquals(checkVerdict(payload({ packageName: 'com.evil.app' }), HASH, now), 'package_mismatch')
})

Deno.test('wrong request hash fails', () => {
  assertEquals(checkVerdict(payload({ hash: 'b'.repeat(64) }), HASH, now), 'request_hash_mismatch')
})

Deno.test('token older than integrityMaxAgeSec fails', () => {
  const old = String(now.getTime() - 301_000)
  assertEquals(checkVerdict(payload({ timestampMillis: old }), HASH, now), 'stale_token')
})

Deno.test('token exactly at the age limit passes', () => {
  const edge = String(now.getTime() - 300_000)
  assertEquals(checkVerdict(payload({ timestampMillis: edge }), HASH, now), null)
})

Deno.test('token from more than the limit in the future fails', () => {
  const future = String(now.getTime() + 301_000)
  assertEquals(checkVerdict(payload({ timestampMillis: future }), HASH, now), 'stale_token')
})

Deno.test('missing timestamp fails', () => {
  const p = payload()
  delete p.requestDetails!.timestampMillis
  assertEquals(checkVerdict(p, HASH, now), 'missing_timestamp')
})

Deno.test('app not recognized by Play fails', () => {
  assertEquals(
    checkVerdict(payload({ app: 'UNRECOGNIZED_VERSION' }), HASH, now),
    'app_not_recognized',
  )
  assertEquals(checkVerdict(payload({ app: 'UNEVALUATED' }), HASH, now), 'app_not_recognized')
})

Deno.test('device without MEETS_DEVICE_INTEGRITY fails', () => {
  assertEquals(
    checkVerdict(payload({ device: ['MEETS_BASIC_INTEGRITY'] }), HASH, now),
    'device_integrity_failed',
  )
  assertEquals(checkVerdict(payload({ device: [] }), HASH, now), 'device_integrity_failed')
})

Deno.test('an empty payload fails on the package check', () => {
  assertEquals(checkVerdict({}, HASH, now), 'package_mismatch')
})

import { assertEquals } from 'jsr:@std/assert@1'
import type { AttestationResult } from '../_shared/contracts.ts'
import { verifyAttestation } from '../_shared/attestation.ts'

const SECRETS = [
  'APPLE_TEAM_ID',
  'APPLE_DEVICECHECK_KEY_ID',
  'APPLE_DEVICECHECK_PRIVATE_KEY',
  'DEVICE_HASH_PEPPER',
  'ANDROID_PACKAGE_NAME',
  'GOOGLE_SERVICE_ACCOUNT_JSON',
]

const WEB_OK: AttestationResult = {
  ok: true,
  platform: 'web',
  reason: null,
  hardwareHash: null,
  iosBanned: false,
  iosBanWritten: false,
}

async function withEnv(mode: string | null, run: () => Promise<void>) {
  const names = ['INTEGRITY_MODE', ...SECRETS]
  const saved = new Map(names.map((name) => [name, Deno.env.get(name)]))
  for (const name of SECRETS) Deno.env.delete(name)
  if (mode === null) Deno.env.delete('INTEGRITY_MODE')
  else Deno.env.set('INTEGRITY_MODE', mode)
  try {
    await run()
  } finally {
    for (const [name, value] of saved) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
}

async function countFetches(run: () => Promise<void>): Promise<number> {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = () => {
    calls++
    return Promise.reject(new Error('network not allowed in this test'))
  }
  try {
    await run()
  } finally {
    globalThis.fetch = original
  }
  return calls
}

const DEVICES = [null, { devicecheck_pending_ban: false }, { devicecheck_pending_ban: true }]

for (const mode of ['log', 'enforce', null]) {
  Deno.test(`web attestation passes without secrets or network (INTEGRITY_MODE=${mode ?? 'unset'})`, () =>
    withEnv(mode, async () => {
      const results: AttestationResult[] = []
      const calls = await countFetches(async () => {
        for (const action of ['register', 'create-post'] as const) {
          for (const device of DEVICES) {
            results.push(
              await verifyAttestation({
                action,
                parts: ['user-1', 'user-1/photo.jpg', '2026-12-06T00:00:00.000Z'],
                attestation: { platform: 'web' },
                device,
              }),
            )
          }
        }
      })
      assertEquals(calls, 0)
      assertEquals(results.length, 6)
      for (const result of results) assertEquals(result, WEB_OK)
    }))
}

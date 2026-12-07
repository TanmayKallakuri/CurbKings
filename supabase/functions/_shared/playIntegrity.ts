import { LIMITS } from './contracts.ts'
import { getGoogleAccessToken } from './googleAuth.ts'

const SCOPE = 'https://www.googleapis.com/auth/playintegrity'

export type IntegrityPayload = {
  requestDetails?: {
    requestPackageName?: string
    requestHash?: string
    timestampMillis?: string | number
  }
  appIntegrity?: { appRecognitionVerdict?: string }
  deviceIntegrity?: { deviceRecognitionVerdict?: string[] }
}

function requireEnv(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not set`)
  return value
}

export async function decodeIntegrityToken(token: string): Promise<IntegrityPayload> {
  const packageName = requireEnv('ANDROID_PACKAGE_NAME')
  const accessToken = await getGoogleAccessToken(SCOPE)
  const res = await fetch(
    `https://playintegrity.googleapis.com/v1/${packageName}:decodeIntegrityToken`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ integrityToken: token }),
    },
  )
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`Play Integrity decode failed with HTTP ${res.status}`)
  }
  const body = (await res.json()) as { tokenPayloadExternal?: IntegrityPayload }
  if (!body.tokenPayloadExternal) throw new Error('Play Integrity decode returned no payload')
  return body.tokenPayloadExternal
}

export function checkVerdict(
  payload: IntegrityPayload,
  expectedHash: string,
  now: Date,
): string | null {
  const details = payload.requestDetails
  if (details?.requestPackageName !== requireEnv('ANDROID_PACKAGE_NAME')) {
    return 'package_mismatch'
  }
  if (details.requestHash !== expectedHash) return 'request_hash_mismatch'

  const issuedAt = Number(details.timestampMillis)
  if (!Number.isFinite(issuedAt)) return 'missing_timestamp'
  if (Math.abs(now.getTime() - issuedAt) > LIMITS.integrityMaxAgeSec * 1000) {
    return 'stale_token'
  }

  if (payload.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED') {
    return 'app_not_recognized'
  }
  if (!payload.deviceIntegrity?.deviceRecognitionVerdict?.includes('MEETS_DEVICE_INTEGRITY')) {
    return 'device_integrity_failed'
  }
  return null
}

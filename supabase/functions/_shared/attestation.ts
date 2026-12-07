import {
  type AttestAction,
  type AttestationResult,
  type DeviceAttestation,
  requestHashInput,
} from './contracts.ts'
import { queryTwoBits, updateTwoBits, validateDeviceToken } from './deviceCheck.ts'
import { checkVerdict, decodeIntegrityToken } from './playIntegrity.ts'

const encoder = new TextEncoder()

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
}

function requireEnv(...names: string[]): void {
  const missing = names.filter((name) => !Deno.env.get(name))
  if (missing.length > 0) throw new Error(`Missing secrets: ${missing.join(', ')}`)
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
}

export async function hmacSha256Hex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

export function expectedRequestHash(action: AttestAction, parts: string[]): Promise<string> {
  return sha256Hex(requestHashInput(action, parts))
}

export function isRecentBanMonth(lastUpdateTime: string | null, now: Date): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(lastUpdateTime ?? '')
  if (!match) return false
  const updated = Number(match[1]) * 12 + Number(match[2]) - 1
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth()
  return updated === current || updated === current - 1
}

async function verifyIos(
  action: AttestAction,
  token: string,
  device: { devicecheck_pending_ban: boolean } | null,
): Promise<AttestationResult> {
  requireEnv('APPLE_TEAM_ID', 'APPLE_DEVICECHECK_KEY_ID', 'APPLE_DEVICECHECK_PRIVATE_KEY')
  const result: AttestationResult = {
    ok: true,
    platform: 'ios',
    reason: null,
    hardwareHash: null,
    iosBanned: false,
    iosBanWritten: false,
  }
  if (!token) return { ...result, ok: false, reason: 'missing_devicecheck_token' }

  try {
    if (device?.devicecheck_pending_ban) {
      await updateTwoBits(token, { bit0: true })
      return { ...result, iosBanWritten: true }
    }
    if (action === 'register') {
      const bits = await queryTwoBits(token)
      const banned = bits.found && bits.bit0 && isRecentBanMonth(bits.lastUpdateTime, new Date())
      return { ...result, iosBanned: banned }
    }
    await validateDeviceToken(token)
    return result
  } catch (error) {
    return { ...result, ok: false, reason: `devicecheck_error: ${errorMessage(error)}` }
  }
}

async function verifyAndroid(
  action: AttestAction,
  parts: string[],
  integrityToken: string,
  androidId: string,
): Promise<AttestationResult> {
  requireEnv('DEVICE_HASH_PEPPER', 'ANDROID_PACKAGE_NAME', 'GOOGLE_SERVICE_ACCOUNT_JSON')
  const pepper = Deno.env.get('DEVICE_HASH_PEPPER') as string
  const result: AttestationResult = {
    ok: true,
    platform: 'android',
    reason: null,
    hardwareHash: androidId ? await hmacSha256Hex(pepper, androidId) : null,
    iosBanned: false,
    iosBanWritten: false,
  }
  if (!integrityToken) return { ...result, ok: false, reason: 'missing_integrity_token' }

  try {
    const payload = await decodeIntegrityToken(integrityToken)
    const reason = checkVerdict(payload, await expectedRequestHash(action, parts), new Date())
    return reason ? { ...result, ok: false, reason } : result
  } catch (error) {
    return { ...result, ok: false, reason: `play_integrity_error: ${errorMessage(error)}` }
  }
}

export async function verifyAttestation(input: {
  action: 'register' | 'create-post'
  parts: string[]
  attestation: DeviceAttestation
  device: { devicecheck_pending_ban: boolean } | null
}): Promise<AttestationResult> {
  const { action, parts, attestation, device } = input
  if (attestation.platform === 'web') {
    return {
      ok: true,
      platform: 'web',
      reason: null,
      hardwareHash: null,
      iosBanned: false,
      iosBanWritten: false,
    }
  }
  if (attestation.platform === 'ios') {
    return await verifyIos(action, attestation.deviceCheckToken, device)
  }
  return await verifyAndroid(action, parts, attestation.integrityToken, attestation.androidId)
}

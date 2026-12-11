import { type SupabaseContext, withSupabase } from 'npm:@supabase/server@1'
import { verifyAttestation } from '../_shared/attestation.ts'
import type {
  DeviceAttestation,
  Platform,
  RegisterDeviceRequest,
  RegisterDeviceResponse,
} from '../_shared/contracts.ts'
import { errorBody } from '../_shared/errorBody.ts'
import {
  isWebPushToken,
  MAX_WEB_PUSH_TOKEN_LENGTH,
  parseWebPushSubscription,
} from '../_shared/webPush.ts'
import { androidBanUntil, iosBanUntil, laterBan } from './bans.ts'

type Admin = SupabaseContext['supabaseAdmin']
type ExistingDevice = {
  platform: Platform
  devicecheck_pending_ban: boolean
  banned_until: string | null
}

const MAX_TOKEN_LENGTH = 16_384

function isString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength
}

function parseAttestation(value: unknown): DeviceAttestation | null {
  if (typeof value !== 'object' || value === null) return null
  const a = value as Record<string, unknown>
  if (a.platform === 'ios' && isString(a.deviceCheckToken, MAX_TOKEN_LENGTH)) {
    return { platform: 'ios', deviceCheckToken: a.deviceCheckToken }
  }
  if (
    a.platform === 'android' && isString(a.integrityToken, MAX_TOKEN_LENGTH) &&
    isString(a.androidId, 128)
  ) {
    return { platform: 'android', integrityToken: a.integrityToken, androidId: a.androidId }
  }
  if (a.platform === 'web') return { platform: 'web' }
  return null
}

function parseRequest(value: unknown): RegisterDeviceRequest | null {
  if (typeof value !== 'object' || value === null) return null
  const body = value as Record<string, unknown>
  const attestation = parseAttestation(body.attestation)
  if (!attestation || attestation.platform !== body.platform) return null
  const pushToken = body.pushToken ?? null
  if (pushToken !== null) {
    // Web sends a browser push subscription; phones send an Expo token.
    const web = attestation.platform === 'web'
    if (!isString(pushToken, web ? MAX_WEB_PUSH_TOKEN_LENGTH : 256)) return null
    if (web ? parseWebPushSubscription(pushToken) === null : isWebPushToken(pushToken)) return null
  }
  if (!isString(body.appVersion, 64)) return null
  return { platform: attestation.platform, pushToken, appVersion: body.appVersion, attestation }
}

function integrityMode(): 'log' | 'enforce' {
  const mode = Deno.env.get('INTEGRITY_MODE')
  if (mode === 'log' || mode === 'enforce') return mode
  throw new Error('INTEGRITY_MODE must be log or enforce')
}

async function hasActiveHashBan(admin: Admin, hardwareHash: string, now: Date): Promise<boolean> {
  const { data, error } = await admin
    .from('device_bans')
    .select('hardware_hash')
    .eq('hardware_hash', hardwareHash)
    .gt('banned_until', now.toISOString())
    .maybeSingle()
  if (error) throw new Error(`Loading device ban failed: ${error.message}`)
  return data !== null
}

async function register(
  admin: Admin,
  authUserId: string,
  request: RegisterDeviceRequest,
): Promise<Response> {
  const mode = integrityMode()

  const { data: existing, error: loadError } = await admin
    .from('devices')
    .select('platform, devicecheck_pending_ban, banned_until')
    .eq('auth_user_id', authUserId)
    .maybeSingle<ExistingDevice>()
  if (loadError) throw new Error(`Loading device failed: ${loadError.message}`)

  if (existing && existing.platform !== request.platform) {
    console.warn(
      `register-device refused a platform change (${existing.platform} to ${request.platform})`,
    )
    return errorBody('integrity_failed', 403)
  }

  const attestation = await verifyAttestation({
    action: 'register',
    parts: [authUserId],
    attestation: request.attestation,
    device: existing,
  })
  if (!attestation.ok) {
    if (mode === 'enforce') return errorBody('integrity_failed', 403)
    console.warn(
      `register-device integrity check failed (${attestation.platform}): ${attestation.reason}`,
    )
  }

  const now = new Date()
  const previousBan = existing?.banned_until ?? null
  let bannedUntil: string | null = null
  if (attestation.iosBanned) bannedUntil = laterBan(previousBan, iosBanUntil(now))
  if (attestation.hardwareHash && await hasActiveHashBan(admin, attestation.hardwareHash, now)) {
    bannedUntil = laterBan(previousBan, androidBanUntil(now))
  }

  const row: Record<string, unknown> = {
    auth_user_id: authUserId,
    platform: request.platform,
    push_token: request.pushToken,
    app_version: request.appVersion,
    last_seen_at: now.toISOString(),
  }
  if (attestation.hardwareHash) row.hardware_hash = attestation.hardwareHash
  if (bannedUntil) row.banned_until = bannedUntil
  if (attestation.iosBanWritten) row.devicecheck_pending_ban = false

  const { data: saved, error: saveError } = await admin
    .from('devices')
    .upsert(row, { onConflict: 'auth_user_id' })
    .select('id, banned_until')
    .single<{ id: string; banned_until: string | null }>()
  if (saveError) throw new Error(`Saving device failed: ${saveError.message}`)

  const banned = saved.banned_until !== null && new Date(saved.banned_until) > now
  const response: RegisterDeviceResponse = {
    deviceId: saved.id,
    status: banned ? 'banned' : 'ok',
    bannedUntil: banned ? saved.banned_until : null,
  }
  return Response.json(response)
}

Deno.serve(
  withSupabase({ auth: 'user' }, async (req, ctx) => {
    const authUserId = ctx.userClaims?.id
    if (!authUserId) return errorBody('unauthorized', 401)

    const request = parseRequest(await req.json().catch(() => null))
    if (!request) return errorBody('bad_request', 400)

    try {
      return await register(ctx.supabaseAdmin, authUserId, request)
    } catch (error) {
      console.error(
        `register-device failed: ${error instanceof Error ? error.message : String(error)}`,
      )
      return errorBody('internal_error', 500)
    }
  }),
)

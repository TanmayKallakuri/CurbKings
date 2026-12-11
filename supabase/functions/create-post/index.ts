import { type SupabaseContext, withSupabase } from 'npm:@supabase/server@1'
import { INTERNAL_RPC, LIMITS, STORAGE_BUCKET } from '../_shared/contracts.ts'
import type {
  CreatePostRejectReason,
  CreatePostRequest,
  CreatePostResponse,
  InternalRpcArgs,
  Platform,
  PushTicketResult,
} from '../_shared/contracts.ts'
import { verifyAttestation } from '../_shared/attestation.ts'
import {
  clearGoneWebSubscriptions,
  type GoneSubscription,
  isGoneWebSubscription,
  sendPush,
} from '../_shared/push.ts'
import { analyzePhoto } from '../_shared/vision.ts'
import { categoryFromLabels } from '../_shared/categories.ts'
import { checkLocation } from '../_shared/locationChecks.ts'
import { errorBody, withErrorBody } from '../_shared/errorBody.ts'
import { buildAlert } from './alert.ts'

const PUSH_BATCH = 100

type DeviceRow = {
  id: string
  platform: Platform
  hardware_hash: string | null
  banned_until: string | null
  devicecheck_pending_ban: boolean
}
type AlertTarget = { device_id: string; push_token: string; distance_m: number }

const reject = (reason: CreatePostRejectReason) =>
  Response.json({ ok: false, reason } satisfies CreatePostResponse)

Deno.serve(
  withSupabase({ auth: 'user' }, withErrorBody('create-post', async (req: Request, ctx: SupabaseContext) => {
    const admin = ctx.supabaseAdmin
    const authUserId = ctx.userClaims!.id
    const rpc = <N extends keyof InternalRpcArgs>(name: N, args: InternalRpcArgs[N]) =>
      admin.rpc(name, args)

    let body: CreatePostRequest
    try {
      body = await req.json()
    } catch {
      return errorBody('bad_request', 400)
    }
    const { photoPath, capture, submit, attestation } = body
    if (!photoPath || !capture || !submit || !attestation) {
      return errorBody('bad_request', 400)
    }

    // 1. posting switch
    const { data: config, error: configError } = await admin
      .from('app_config').select('posting_enabled').eq('id', 1).single()
    if (configError) throw configError
    if (!config.posting_enabled) return reject('posting_paused')

    // 2. device
    const { data: device, error: deviceError } = await admin
      .from('devices')
      .select('id, platform, hardware_hash, banned_until, devicecheck_pending_ban')
      .eq('auth_user_id', authUserId)
      .maybeSingle<DeviceRow>()
    if (deviceError) throw deviceError
    if (!device) return errorBody('device_not_found', 403)
    if (device.banned_until && new Date(device.banned_until) > new Date()) return reject('banned')

    // 3. photo path
    if (!photoPath.startsWith(`${authUserId}/`) || !photoPath.endsWith('.jpg')) {
      return reject('bad_photo')
    }

    // 4. rate limit
    const { data: counts, error: countsError } = await rpc(INTERNAL_RPC.recentPostCounts, {
      p_device_id: device.id,
      p_hardware_hash: device.hardware_hash,
    })
    if (countsError) throw countsError
    const count = Array.isArray(counts) ? counts[0] : counts
    if (count.last_hour >= LIMITS.postsPerHour || count.last_day >= LIMITS.postsPerDay) {
      return reject('rate_limited')
    }

    // 5. location
    const locationReason = checkLocation(capture, submit, new Date())
    if (locationReason) return reject(locationReason)

    // 6. attestation
    if (attestation.platform !== device.platform) {
      console.warn('create-post attestation platform does not match the device', device.platform)
      return reject('integrity_failed')
    }
    const attested = await verifyAttestation({
      action: 'create-post',
      parts: [authUserId, photoPath, capture.at],
      attestation,
      device: { devicecheck_pending_ban: device.devicecheck_pending_ban },
    })
    if (!attested.ok) {
      console.warn('create-post attestation failed', attested.platform, attested.reason)
      if (Deno.env.get('INTEGRITY_MODE') !== 'log') return reject('integrity_failed')
    }

    // 7. photo
    const { data: blob, error: downloadError } = await admin.storage
      .from(STORAGE_BUCKET).download(photoPath)
    if (downloadError || !blob || blob.size > LIMITS.photoMaxBytes) return reject('bad_photo')
    const bytes = new Uint8Array(await blob.arrayBuffer())

    // 8. moderation
    const vision = await analyzePhoto(bytes)
    const labelNames = vision.labels.map((l) => l.description)
    const logModeration = async (decision: 'allowed' | 'unsafe' | 'not_an_item') => {
      const { error } = await admin.from('moderation_events').insert({
        device_id: device.id,
        photo_path: photoPath,
        decision,
        safe_search: vision.safeSearch,
        labels: labelNames,
      })
      if (error) throw error
    }
    const removePhoto = async () => {
      const { error } = await admin.storage.from(STORAGE_BUCKET).remove([photoPath])
      if (error) console.error('create-post photo removal failed', error.message)
    }

    if (vision.unsafe) {
      await removePhoto()
      await logModeration('unsafe')
      const { error } = await rpc(INTERNAL_RPC.addStrike, {
        p_device_id: device.id,
        p_reason: 'unsafe_image',
      })
      if (error) throw error
      return reject('unsafe_image')
    }
    const category = categoryFromLabels(vision.labels)
    if (!category) {
      await removePhoto()
      await logModeration('not_an_item')
      return reject('not_an_item')
    }

    // 9. create the post
    const { data: postId, error: postError } = await rpc(INTERNAL_RPC.createPostRow, {
      p_device_id: device.id,
      p_photo_path: photoPath,
      p_category: category,
      p_labels: labelNames,
      p_lat: capture.lat,
      p_lng: capture.lng,
    })
    if (postError) throw postError
    await logModeration('allowed')

    // 10. fan out
    const { data: targets, error: targetsError } = await rpc(INTERNAL_RPC.alertTargets, {
      p_post_id: postId,
    })
    if (targetsError) throw targetsError

    let notified = 0
    const logRows: Array<Record<string, unknown>> = []
    const gone: GoneSubscription[] = []
    const alertTargets = (targets ?? []) as AlertTarget[]
    for (let i = 0; i < alertTargets.length; i += PUSH_BATCH) {
      const batch = alertTargets.slice(i, i + PUSH_BATCH)
      const tickets: PushTicketResult[] = await sendPush(
        batch.map((t) => buildAlert(t.push_token, postId, category, t.distance_m)),
      )
      batch.forEach((t, j) => {
        const ticket = tickets[j]
        if (ticket?.status === 'ok') notified++
        if (isGoneWebSubscription(t.push_token, ticket)) {
          gone.push({ id: t.device_id, token: t.push_token })
        }
        logRows.push({
          post_id: postId,
          device_id: t.device_id,
          kind: 'alert',
          ticket_id: ticket?.status === 'ok' ? ticket.id : null,
          error: ticket?.status === 'error' ? (ticket.error ?? ticket.message) : null,
        })
      })
    }
    if (logRows.length > 0) {
      const { error } = await admin.from('notification_log').insert(logRows)
      if (error) console.error('create-post notification_log insert failed', error.message)
    }
    const cleared = await clearGoneWebSubscriptions(admin, gone)
    if (cleared === null) console.error('create-post clearing gone web subscriptions failed')

    // 11. done
    return Response.json({ ok: true, postId, category, notified } satisfies CreatePostResponse)
  })),
)

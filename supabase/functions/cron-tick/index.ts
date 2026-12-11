import { withSupabase } from 'npm:@supabase/server@1'
import {
  ANDROID_CHANNELS,
  CATEGORY_NOUN,
  INTERNAL_RPC,
  NUDGE_CATEGORY_ID,
  STORAGE_BUCKET,
} from '../_shared/contracts.ts'
import type { Category, InternalRpcArgs, PushMessage } from '../_shared/contracts.ts'
import {
  clearGoneWebSubscriptions,
  fetchReceipts,
  type GoneSubscription,
  isGoneWebSubscription,
  sendPush,
} from '../_shared/push.ts'

const MIN = 60_000
const REMOVE_CHUNK = 100

type NudgeRow = { post_id: string; device_id: string; push_token: string; category: string }
type LogRow = { id: number; device_id: string; ticket_id: string }

const nounFor = (category: string) => CATEGORY_NOUN[category as Category] ?? CATEGORY_NOUN.other

Deno.serve(
  withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const db = ctx.supabaseAdmin
    const errors: string[] = []
    const counts = { expired: 0, nudged: 0, receiptsChecked: 0, tokensCleared: 0, photosDeleted: 0 }

    function rpc<N extends keyof InternalRpcArgs>(name: N, args: InternalRpcArgs[N]) {
      return db.rpc(name, args)
    }

    async function step(name: string, run: () => Promise<void>) {
      try {
        await run()
      } catch (e) {
        errors.push(name)
        console.error(`cron-tick ${name} failed:`, e instanceof Error ? e.message : String(e))
      }
    }

    await step('expire', async () => {
      const { data, error } = await rpc(INTERNAL_RPC.expirePosts, {})
      if (error) throw error
      counts.expired = Number(data ?? 0)
    })

    await step('nudge', async () => {
      const { data, error } = await rpc(INTERNAL_RPC.postsDueForNudge, {})
      if (error) throw error
      const due = (data ?? []) as NudgeRow[]
      if (due.length === 0) return

      const messages: PushMessage[] = due.map((row) => ({
        to: row.push_token,
        title: `Is the ${nounFor(row.category)} still there?`,
        body: 'Tap Yes to keep it up, or No to take it down.',
        data: { type: 'nudge', postId: row.post_id },
        categoryId: NUDGE_CATEGORY_ID,
        channelId: ANDROID_CHANNELS.nudges,
      }))
      const tickets = await sendPush(messages)

      const logRows: Record<string, unknown>[] = []
      const gone: GoneSubscription[] = []
      let failed = false
      for (let i = 0; i < due.length; i++) {
        const row = due[i]
        const ticket = tickets[i]
        const transient = ticket.status === 'error' && ticket.error === null
        if (!transient) {
          const { error: markError } = await rpc(INTERNAL_RPC.markNudgeSent, { p_post_id: row.post_id })
          if (markError) {
            failed = true
            continue
          }
        }
        if (ticket.status === 'ok') counts.nudged++
        if (isGoneWebSubscription(row.push_token, ticket)) {
          gone.push({ id: row.device_id, token: row.push_token })
        }
        logRows.push({
          post_id: row.post_id,
          device_id: row.device_id,
          kind: 'nudge',
          ticket_id: ticket.status === 'ok' ? ticket.id : null,
          error: ticket.status === 'error' ? (ticket.error ?? ticket.message) : null,
        })
      }
      if (logRows.length > 0) {
        const { error: logError } = await db.from('notification_log').insert(logRows)
        if (logError) throw logError
      }
      const cleared = await clearGoneWebSubscriptions(db, gone)
      if (cleared === null) throw new Error('clearing gone web subscriptions failed')
      counts.tokensCleared += cleared
      if (failed) throw new Error('mark_nudge_sent failed for some posts')
    })

    await step('receipts', async () => {
      const now = Date.now()
      const { data, error } = await db
        .from('notification_log')
        .select('id, device_id, ticket_id')
        .not('ticket_id', 'is', null)
        .is('receipt_checked_at', null)
        .lte('sent_at', new Date(now - 15 * MIN).toISOString())
        .gte('sent_at', new Date(now - 23 * 60 * MIN).toISOString())
      if (error) throw error
      const pending = (data ?? []) as LogRow[]
      if (pending.length === 0) return

      const receipts = await fetchReceipts(pending.map((r) => r.ticket_id))
      const checkedAt = new Date().toISOString()
      const okIds: number[] = []
      const staleDevices = new Set<string>()
      let failed = false

      for (const row of pending) {
        const receipt = receipts[row.ticket_id]
        if (!receipt) continue
        counts.receiptsChecked++
        if (receipt.status === 'ok') {
          okIds.push(row.id)
          continue
        }
        if (receipt.error === 'DeviceNotRegistered') staleDevices.add(row.device_id)
        const { error: updateError } = await db
          .from('notification_log')
          .update({ error: receipt.error ?? receipt.message, receipt_checked_at: checkedAt })
          .eq('id', row.id)
        if (updateError) failed = true
      }

      if (okIds.length > 0) {
        const { error: okError } = await db
          .from('notification_log')
          .update({ receipt_checked_at: checkedAt })
          .in('id', okIds)
        if (okError) failed = true
      }

      if (staleDevices.size > 0) {
        const { data: cleared, error: clearError } = await db
          .from('devices')
          .update({ push_token: null })
          .in('id', [...staleDevices])
          .select('id')
        if (clearError) failed = true
        counts.tokensCleared += cleared?.length ?? 0
      }
      if (failed) throw new Error('receipt bookkeeping failed for some rows')
    })

    await step('photos', async () => {
      const { data, error } = await rpc(INTERNAL_RPC.photosToDelete, {})
      if (error) throw error
      const paths = ((data ?? []) as (string | { photo_path: string })[]).map((r) =>
        typeof r === 'string' ? r : r.photo_path
      )
      let failed = false

      for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
        const part = paths.slice(i, i + REMOVE_CHUNK)
        const { error: removeError } = await db.storage.from(STORAGE_BUCKET).remove(part)
        if (removeError) {
          failed = true
          continue
        }
        const { error: markError } = await rpc(INTERNAL_RPC.markPhotosDeleted, { p_paths: part })
        if (markError) {
          failed = true
          continue
        }
        counts.photosDeleted += part.length
      }
      if (failed) throw new Error('photo removal failed for some chunks')
    })

    return Response.json({ ...counts, errors })
  }),
)

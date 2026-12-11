import type { PushMessage, PushReceipt, PushTicketResult } from './contracts.ts'
import { isWebPushToken, sendWebPush } from './webPush.ts'

const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push'
const pushApi = () => Deno.env.get('EXPO_PUSH_API_URL') || EXPO_PUSH_API
const SEND_CHUNK = 100
const RECEIPT_CHUNK = 1000

const HEADERS = {
  'accept': 'application/json',
  'accept-encoding': 'gzip, deflate',
  'content-type': 'application/json',
}

type ExpoEntry = {
  status?: string
  id?: string
  message?: string
  details?: { error?: string }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function toTicket(entry: ExpoEntry | undefined): PushTicketResult {
  if (entry?.status === 'ok' && entry.id) return { status: 'ok', id: entry.id }
  return {
    status: 'error',
    message: entry?.message ?? 'missing ticket in Expo response',
    error: entry?.details?.error ?? null,
  }
}

function toReceipt(entry: ExpoEntry): PushReceipt {
  if (entry.status === 'ok') return { status: 'ok' }
  return {
    status: 'error',
    message: entry.message ?? 'unknown receipt error',
    error: entry.details?.error ?? null,
  }
}

async function postJson(url: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', headers: HEADERS, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`Expo responded with HTTP ${res.status}`)
  return await res.json()
}

// Web devices store a browser subscription in place of an Expo token; each kind goes to
// its own service and the results come back in the order the messages were given.
export async function sendPush(messages: PushMessage[]): Promise<PushTicketResult[]> {
  const web: number[] = []
  const expo: number[] = []
  messages.forEach((m, i) => (isWebPushToken(m.to) ? web : expo).push(i))

  const [webResults, expoResults] = await Promise.all([
    sendWebPush(web.map((i) => messages[i])),
    sendExpoPush(expo.map((i) => messages[i])),
  ])
  const results = new Array<PushTicketResult>(messages.length)
  web.forEach((i, n) => (results[i] = webResults[n]))
  expo.forEach((i, n) => (results[i] = expoResults[n]))
  return results
}

// A browser subscription that the push service reports as gone. There are no receipts on
// web, so this is the only moment to learn it and the caller should clear the token.
export function isGoneWebSubscription(token: string, ticket: PushTicketResult | undefined): boolean {
  return isWebPushToken(token) && ticket?.status === 'error' &&
    ticket.error === 'DeviceNotRegistered'
}

export type GoneSubscription = { id: string; token: string }

type DevicesClient = {
  from(table: 'devices'): {
    update(values: { push_token: null }): {
      eq(column: string, value: string): {
        eq(column: string, value: string): {
          select(columns: string): PromiseLike<{ data: unknown[] | null; error: unknown }>
        }
      }
    }
  }
}

// Clears only a token that is still the one the push service refused, so a browser that
// subscribed again in the meantime keeps its new subscription. Returns how many rows were
// cleared, or null when any update failed.
export async function clearGoneWebSubscriptions(
  db: DevicesClient,
  gone: GoneSubscription[],
): Promise<number | null> {
  let cleared = 0
  let failed = false
  for (const { id, token } of gone) {
    const { data, error } = await db
      .from('devices')
      .update({ push_token: null })
      .eq('id', id)
      .eq('push_token', token)
      .select('id')
    if (error) failed = true
    else cleared += data?.length ?? 0
  }
  return failed ? null : cleared
}

async function sendExpoPush(messages: PushMessage[]): Promise<PushTicketResult[]> {
  const results: PushTicketResult[] = []
  for (const part of chunk(messages, SEND_CHUNK)) {
    try {
      const json = await postJson(`${pushApi()}/send`, part)
      const data = Array.isArray(json.data) ? (json.data as ExpoEntry[]) : null
      if (!data) throw new Error('Expo response had no ticket data')
      for (let i = 0; i < part.length; i++) results.push(toTicket(data[i]))
    } catch (e) {
      const message = errorMessage(e)
      for (let i = 0; i < part.length; i++) results.push({ status: 'error', message, error: null })
    }
  }
  return results
}

export async function fetchReceipts(ticketIds: string[]): Promise<Record<string, PushReceipt>> {
  const receipts: Record<string, PushReceipt> = {}
  for (const ids of chunk(ticketIds, RECEIPT_CHUNK)) {
    try {
      const json = await postJson(`${pushApi()}/getReceipts`, { ids })
      const data = (json.data ?? {}) as Record<string, ExpoEntry>
      for (const [id, entry] of Object.entries(data)) receipts[id] = toReceipt(entry)
    } catch {
      // chunk omitted: its tickets stay unchecked and are retried on the next tick
    }
  }
  return receipts
}

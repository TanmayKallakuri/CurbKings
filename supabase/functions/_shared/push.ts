import type { PushMessage, PushReceipt, PushTicketResult } from './contracts.ts'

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

export async function sendPush(messages: PushMessage[]): Promise<PushTicketResult[]> {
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

import type { PushMessage, PushReceipt, PushTicketResult } from './contracts.ts'

export function sendPush(_messages: PushMessage[]): Promise<PushTicketResult[]> {
  throw new Error('not implemented')
}

export function fetchReceipts(_ticketIds: string[]): Promise<Record<string, PushReceipt>> {
  throw new Error('not implemented')
}

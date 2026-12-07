import { LIMITS } from '../_shared/contracts.ts'

export function androidBanUntil(now: Date): Date {
  return new Date(now.getTime() + LIMITS.banDays * 24 * 60 * 60 * 1000)
}

export function iosBanUntil(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 1) - 1)
}

export function laterBan(existing: string | null, next: Date): string {
  if (existing && new Date(existing).getTime() > next.getTime()) return existing
  return next.toISOString()
}

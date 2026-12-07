import { assertEquals } from 'jsr:@std/assert@1'
import { isRecentBanMonth } from '../_shared/attestation.ts'
import { parseTwoBits } from '../_shared/deviceCheck.ts'
import { androidBanUntil, iosBanUntil, laterBan } from '../register-device/bans.ts'

const now = new Date('2026-12-06T18:00:00.000Z')

Deno.test('bit set this month or last month counts as banned', () => {
  assertEquals(isRecentBanMonth('2026-12', now), true)
  assertEquals(isRecentBanMonth('2026-11', now), true)
})

Deno.test('bit set two or more months ago is ignored', () => {
  assertEquals(isRecentBanMonth('2026-10', now), false)
  assertEquals(isRecentBanMonth('2025-12', now), false)
})

Deno.test('a future month is ignored', () => {
  assertEquals(isRecentBanMonth('2027-01', now), false)
})

Deno.test('previous month works across the year boundary', () => {
  const january = new Date('2027-01-01T00:00:00.000Z')
  assertEquals(isRecentBanMonth('2026-12', january), true)
  assertEquals(isRecentBanMonth('2027-01', january), true)
  assertEquals(isRecentBanMonth('2026-11', january), false)
})

Deno.test('the month is taken in UTC', () => {
  const lateLocal = new Date('2027-01-01T02:00:00.000Z')
  assertEquals(isRecentBanMonth('2026-11', lateLocal), false)
})

Deno.test('missing or malformed last_update_time is not a ban', () => {
  assertEquals(isRecentBanMonth(null, now), false)
  assertEquals(isRecentBanMonth('2026-12-01', now), false)
  assertEquals(isRecentBanMonth('', now), false)
})

Deno.test('parseTwoBits reads the Apple query response', () => {
  assertEquals(parseTwoBits('{"bit0":true,"bit1":false,"last_update_time":"2026-11"}'), {
    found: true,
    bit0: true,
    bit1: false,
    lastUpdateTime: '2026-11',
  })
})

Deno.test('parseTwoBits treats the plain text bit state not found reply as not found', () => {
  assertEquals(parseTwoBits('Failed to find bit state'), { found: false })
  assertEquals(parseTwoBits(''), { found: false })
})

Deno.test('iOS bit bans run to the end of next month in UTC', () => {
  assertEquals(iosBanUntil(now).toISOString(), '2027-01-31T23:59:59.999Z')
  assertEquals(
    iosBanUntil(new Date('2027-01-31T23:00:00.000Z')).toISOString(),
    '2027-02-28T23:59:59.999Z',
  )
})

Deno.test('Android hash bans run 30 days from now', () => {
  assertEquals(androidBanUntil(now).toISOString(), '2027-01-05T18:00:00.000Z')
})

Deno.test('laterBan never shortens an existing ban', () => {
  const next = new Date('2027-01-05T18:00:00.000Z')
  assertEquals(laterBan(null, next), '2027-01-05T18:00:00.000Z')
  assertEquals(laterBan('2026-12-01T00:00:00.000Z', next), '2027-01-05T18:00:00.000Z')
  assertEquals(laterBan('2027-06-01T00:00:00.000Z', next), '2027-06-01T00:00:00.000Z')
})

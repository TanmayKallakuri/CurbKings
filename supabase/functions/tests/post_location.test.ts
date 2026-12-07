import { assertEquals } from 'jsr:@std/assert@1'
import { checkLocation } from '../_shared/locationChecks.ts'
import type { GeoFix } from '../_shared/contracts.ts'

const now = new Date('2026-12-06T18:00:00.000Z')
const at = (offsetSec: number) => new Date(now.getTime() + offsetSec * 1000).toISOString()
const fix = (over: Partial<GeoFix> = {}): GeoFix => ({
  lat: 37.8716,
  lng: -122.2727,
  accuracyM: 10,
  mocked: false,
  at: at(-30),
  ...over,
})
// 1 degree of latitude is about 111,195 m, so 0.001 deg is about 111 m
const northBy = (deg: number) => fix({ lat: 37.8716 + deg })

Deno.test('clean fixes pass', () => {
  assertEquals(checkLocation(fix(), fix(), now), null)
})

Deno.test('mocked capture or submit', () => {
  assertEquals(checkLocation(fix({ mocked: true }), fix(), now), 'mocked_location')
  assertEquals(checkLocation(fix(), fix({ mocked: true }), now), 'mocked_location')
})

Deno.test('mocked is checked before stale', () => {
  assertEquals(checkLocation(fix({ mocked: true, at: at(-9999) }), fix(), now), 'mocked_location')
})

Deno.test('stale capture boundaries', () => {
  assertEquals(checkLocation(fix({ at: at(-600) }), fix(), now), null)
  assertEquals(checkLocation(fix({ at: at(-601) }), fix(), now), 'stale_capture')
  assertEquals(checkLocation(fix({ at: at(60) }), fix(), now), null)
  assertEquals(checkLocation(fix({ at: at(61) }), fix(), now), 'stale_capture')
})

Deno.test('unparseable capture time is stale', () => {
  assertEquals(checkLocation(fix({ at: 'not a date' }), fix(), now), 'stale_capture')
})

Deno.test('accuracy boundary', () => {
  assertEquals(checkLocation(fix({ accuracyM: 100 }), fix(), now), null)
  assertEquals(checkLocation(fix({ accuracyM: 100.1 }), fix(), now), 'low_accuracy')
  assertEquals(checkLocation(fix({ accuracyM: 9999 }), fix(), now), 'low_accuracy')
})

Deno.test('stale is checked before low accuracy', () => {
  assertEquals(
    checkLocation(fix({ at: at(-700), accuracyM: 500 }), fix(), now),
    'stale_capture',
  )
})

Deno.test('capture to submit distance boundary', () => {
  assertEquals(checkLocation(fix(), northBy(0.00134), now), null) // about 149 m
  assertEquals(checkLocation(fix(), northBy(0.00137), now), 'location_mismatch') // about 152 m
  assertEquals(checkLocation(fix(), northBy(0.01), now), 'location_mismatch')
})

Deno.test('low accuracy is checked before mismatch', () => {
  assertEquals(checkLocation(fix({ accuracyM: 500 }), northBy(0.01), now), 'low_accuracy')
})

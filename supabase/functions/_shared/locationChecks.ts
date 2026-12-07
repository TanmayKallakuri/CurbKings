import { LIMITS } from './contracts.ts'
import type { CreatePostRejectReason, GeoFix } from './contracts.ts'

const EARTH_RADIUS_M = 6_371_000

function distanceM(a: GeoFix, b: GeoFix): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function checkLocation(
  capture: GeoFix,
  submit: GeoFix,
  now: Date,
): CreatePostRejectReason | null {
  if (capture.mocked || submit.mocked) return 'mocked_location'

  const ageMs = now.getTime() - new Date(capture.at).getTime()
  if (
    !Number.isFinite(ageMs) ||
    ageMs > LIMITS.captureMaxAgeSec * 1000 ||
    ageMs < -LIMITS.captureFutureSkewSec * 1000
  ) return 'stale_capture'

  if (!(capture.accuracyM <= LIMITS.captureMaxAccuracyM)) return 'low_accuracy'

  if (!(distanceM(capture, submit) <= LIMITS.captureToSubmitMaxM)) return 'location_mismatch'

  return null
}

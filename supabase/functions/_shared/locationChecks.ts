import type { CreatePostRejectReason, GeoFix } from './contracts.ts'

export function checkLocation(
  _capture: GeoFix,
  _submit: GeoFix,
  _now: Date,
): CreatePostRejectReason | null {
  throw new Error('not implemented')
}

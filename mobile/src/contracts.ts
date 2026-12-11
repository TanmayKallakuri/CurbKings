// Generated from shared/contracts.ts. Do not edit.
export type Platform = 'ios' | 'android' | 'web'

export const CATEGORIES = [
  'furniture', 'electronics', 'kitchen', 'books', 'clothing',
  'decor', 'sports', 'kids', 'plants', 'other',
] as const
export type Category = (typeof CATEGORIES)[number]

export const CATEGORY_NOUN: Record<Category, string> = {
  furniture: 'furniture', electronics: 'electronics', kitchen: 'kitchen stuff',
  books: 'books', clothing: 'clothes', decor: 'decor', sports: 'sports gear',
  kids: 'kids stuff', plants: 'plants', other: 'stuff',
}

export type PostStatus = 'live' | 'gone' | 'expired' | 'hidden'
export type ReportReason = 'unsafe' | 'not_free' | 'spam' | 'other'

export const LIMITS = {
  radiusOptionsM: [400, 800, 1200, 1600],
  defaultRadiusM: 1200,
  maxRadiusM: 1600,
  postsPerHour: 3,
  postsPerDay: 10,
  alertsPerDevicePerHour: 6,
  notHereThreshold: 2,
  notHereMaxDistanceM: 200,
  reportsToHide: 3,
  strikesToBan: 3,
  banDays: 30,
  captureMaxAgeSec: 600,
  captureFutureSkewSec: 60,
  captureMaxAccuracyM: 100,
  captureToSubmitMaxM: 150,
  alertLocationStaleDays: 7,
  photoMaxBytes: 3_000_000,
  photoMaxEdgePx: 1280,
  photoJpegQuality: 0.7,
  integrityMaxAgeSec: 300,
  visionMinLabelScore: 0.6,
} as const

export const STORAGE_BUCKET = 'post-photos'
export const photoPathFor = (authUserId: string, id: string) => `${authUserId}/${id}.jpg`

export type GeoFix = {
  lat: number
  lng: number
  accuracyM: number
  mocked: boolean
  at: string
}

export type DeviceAttestation =
  | { platform: 'ios'; deviceCheckToken: string }
  | { platform: 'android'; integrityToken: string; androidId: string }
  | { platform: 'web' }

export type AttestAction = 'register' | 'create-post'
export const requestHashInput = (action: AttestAction, parts: string[]) =>
  [action, ...parts].join('|')

export type AttestationResult = {
  ok: boolean
  platform: Platform
  reason: string | null
  hardwareHash: string | null
  iosBanned: boolean
  iosBanWritten: boolean
}

export type RegisterDeviceRequest = {
  platform: Platform
  pushToken: string | null
  appVersion: string
  attestation: DeviceAttestation
}
export type RegisterDeviceResponse = {
  deviceId: string
  status: 'ok' | 'banned'
  bannedUntil: string | null
}

export type CreatePostRequest = {
  photoPath: string
  capture: GeoFix
  submit: GeoFix
  attestation: DeviceAttestation
}
export type CreatePostRejectReason =
  | 'posting_paused' | 'banned' | 'rate_limited' | 'stale_capture'
  | 'low_accuracy' | 'location_mismatch' | 'mocked_location'
  | 'integrity_failed' | 'bad_photo' | 'unsafe_image' | 'not_an_item'
export type CreatePostResponse =
  | { ok: true; postId: string; category: Category; notified: number }
  | { ok: false; reason: CreatePostRejectReason }

export const FUNCTION_ERROR_CODES = [
  'bad_request', 'unauthorized', 'device_not_found', 'integrity_failed', 'internal_error',
  'vision_key_missing', 'gemini_key_missing', 'vision_provider_invalid', 'vision_unavailable',
] as const
export type FunctionErrorCode = (typeof FUNCTION_ERROR_CODES)[number]
export type FunctionErrorBody = { error: FunctionErrorCode }

export type NearbyPost = {
  id: string
  category: Category
  photo_path: string
  display_lat: number
  display_lng: number
  distance_m: number
  created_at: string
  is_mine: boolean
}

export type MyDevice = {
  device_id: string
  status: 'ok' | 'banned'
  banned_until: string | null
  notify_enabled: boolean
  radius_m: number
  categories: Category[]
  strikes: number
}

export type NudgeResult = 'kept' | 'ended' | 'not_yours' | 'not_live'
export type NotHereResult =
  | 'counted' | 'removed' | 'too_far' | 'already_voted' | 'own_post' | 'not_live'
export type ReportResult = 'reported' | 'hidden' | 'already_reported'

export const RPC = {
  myDevice: 'my_device',
  updateMySettings: 'update_my_settings',
  updateMyLocation: 'update_my_location',
  nearbyPosts: 'nearby_posts',
  respondNudge: 'respond_nudge',
  markNotHere: 'mark_not_here',
  reportPost: 'report_post',
  deleteMyData: 'delete_my_data',
} as const

export type RpcArgs = {
  my_device: Record<string, never>
  update_my_settings: { p_radius_m: number; p_categories: Category[]; p_notify_enabled: boolean }
  update_my_location: { p_lat: number; p_lng: number }
  nearby_posts: { p_lat: number; p_lng: number }
  respond_nudge: { p_post_id: string; p_still_there: boolean }
  mark_not_here: { p_post_id: string; p_lat: number; p_lng: number }
  report_post: { p_post_id: string; p_reason: ReportReason }
  delete_my_data: Record<string, never>
}

export const INTERNAL_RPC = {
  recentPostCounts: 'recent_post_counts',
  createPostRow: 'create_post_row',
  alertTargets: 'alert_targets',
  addStrike: 'add_strike',
  postsDueForNudge: 'posts_due_for_nudge',
  markNudgeSent: 'mark_nudge_sent',
  expirePosts: 'expire_posts',
  photosToDelete: 'photos_to_delete',
  markPhotosDeleted: 'mark_photos_deleted',
} as const

export type InternalRpcArgs = {
  recent_post_counts: { p_device_id: string; p_hardware_hash: string | null }
  create_post_row: {
    p_device_id: string; p_photo_path: string; p_category: Category
    p_labels: string[]; p_lat: number; p_lng: number
  }
  alert_targets: { p_post_id: string }
  add_strike: { p_device_id: string; p_reason: string }
  posts_due_for_nudge: Record<string, never>
  mark_nudge_sent: { p_post_id: string }
  expire_posts: Record<string, never>
  photos_to_delete: Record<string, never>
  mark_photos_deleted: { p_paths: string[] }
}

export const FUNCTIONS = {
  registerDevice: 'register-device',
  createPost: 'create-post',
  cronTick: 'cron-tick',
} as const

export type PushData =
  | { type: 'new_post'; postId: string }
  | { type: 'nudge'; postId: string }

export const NUDGE_CATEGORY_ID = 'still_there'
export const NUDGE_ACTIONS = { yes: 'still_there_yes', no: 'still_there_no' } as const
export const ANDROID_CHANNELS = { alerts: 'alerts', nudges: 'nudges' } as const

export type PushMessage = {
  to: string
  title: string
  body: string
  data: PushData
  channelId: string
  categoryId?: string
  sound?: 'default'
  ttl?: number
}
export type PushTicketResult =
  // id is null for web push, which has no receipts to check later
  | { status: 'ok'; id: string | null }
  | { status: 'error'; message: string; error: string | null }
export type PushReceipt =
  | { status: 'ok' }
  | { status: 'error'; message: string; error: string | null }

export type VisionLikelihood =
  | 'UNKNOWN' | 'VERY_UNLIKELY' | 'UNLIKELY' | 'POSSIBLE' | 'LIKELY' | 'VERY_LIKELY'
export type VisionLabel = { description: string; score: number }
export type VisionResult = {
  safeSearch: {
    adult: VisionLikelihood; violence: VisionLikelihood
    racy: VisionLikelihood; medical: VisionLikelihood; spoof: VisionLikelihood
  }
  labels: VisionLabel[]
  unsafe: boolean
}

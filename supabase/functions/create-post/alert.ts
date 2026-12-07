import { ANDROID_CHANNELS, CATEGORY_NOUN } from '../_shared/contracts.ts'
import type { Category, PushMessage } from '../_shared/contracts.ts'

const METERS_PER_MILE = 1609.344

export function formatDistance(distanceM: number): string {
  const miles = distanceM / METERS_PER_MILE
  return miles < 0.1 ? 'under 0.1 mi' : `${miles.toFixed(1)} mi`
}

export function buildAlert(
  pushToken: string,
  postId: string,
  category: Category,
  distanceM: number,
): PushMessage {
  const distance = formatDistance(distanceM)
  const body = distance.startsWith('under')
    ? 'Under 0.1 mi away. Tap to see it.'
    : `About ${distance} away. Tap to see it.`
  return {
    to: pushToken,
    title: `Free ${CATEGORY_NOUN[category]} nearby`,
    body,
    data: { type: 'new_post', postId },
    channelId: ANDROID_CHANNELS.alerts,
    sound: 'default',
    ttl: 3600,
  }
}

import * as Location from 'expo-location'
import { Platform } from 'react-native'
import type { GeoFix } from '@/contracts'

export async function getFix(): Promise<GeoFix> {
  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
    // expo-location on web defaults the browser's maximumAge to Infinity, which can return an old cached fix.
    ...(Platform.OS === 'web' ? { maximumAge: 0 } : {}),
  })
  return {
    lat: location.coords.latitude,
    lng: location.coords.longitude,
    accuracyM: location.coords.accuracy ?? 9999,
    mocked: location.mocked === true,
    at: new Date(location.timestamp).toISOString(),
  }
}

type Point = { lat: number; lng: number }

export function metersBetween(a: Point, b: Point): number {
  const earthRadiusM = 6371000
  const rad = (deg: number) => (deg * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * earthRadiusM * Math.asin(Math.sqrt(h))
}

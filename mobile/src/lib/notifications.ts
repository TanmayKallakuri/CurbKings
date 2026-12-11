import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'
import { ANDROID_CHANNELS, NUDGE_ACTIONS, NUDGE_CATEGORY_ID } from '@/contracts'

export type WebPushState = 'unsupported' | 'needs_install' | 'denied' | 'off' | 'on'
export type WebPushFailure = 'unsupported' | 'needs_install' | 'denied' | 'dismissed' | 'failed'
export type WebPushResult = { ok: true; token: string } | { ok: false; reason: WebPushFailure }

export type StartupPushToken = {
  token: string | null
  // Set when the token could not be read in time; resolves to a correction, or null for none.
  late: Promise<{ token: string | null } | null> | null
}

const WEB_ALERTS_OFF_KEY = 'curb.webAlertsOff'
const WEB_TOKEN_KEY = 'curb.webPushToken'
const STARTUP_TOKEN_TIMEOUT_MS = 4000
const WEB_TOKEN_MAX = 2048
const WORKER_READY_TIMEOUT_MS = 8000

let workerRegistration: Promise<ServiceWorkerRegistration | null> | null = null

function vapidKey(): Uint8Array<ArrayBuffer> | null {
  const raw = (process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY ?? '').trim()
  if (!raw) return null
  try {
    const binary = atob(raw.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''))
    if (binary.length !== 65 || binary.charCodeAt(0) !== 4) return null
    const bytes = new Uint8Array(new ArrayBuffer(binary.length))
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function isIosBrowser(): boolean {
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true
  // iPadOS reports itself as a Mac; only the touch points tell them apart.
  return /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1
}

function isStandalone(): boolean {
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true
  return typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
}

function webPushAvailability(): 'ok' | 'unsupported' | 'needs_install' {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'unsupported'
  }
  if (!vapidKey()) return 'unsupported'
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok'
  return isIosBrowser() && !isStandalone() ? 'needs_install' : 'unsupported'
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null)
  }
  if (!workerRegistration) {
    try {
      workerRegistration = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
        workerRegistration = null
        return null
      })
    } catch {
      return Promise.resolve(null)
    }
  }
  return workerRegistration
}

// Subscribing needs an active worker, and `ready` never settles if the install fails.
async function activeRegistration(): Promise<ServiceWorkerRegistration | null> {
  const registration = await registerServiceWorker()
  if (!registration || registration.active) return registration
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), WORKER_READY_TIMEOUT_MS)
  })
  try {
    return await Promise.race([navigator.serviceWorker.ready, timedOut])
  } finally {
    clearTimeout(timer)
  }
}

function usesKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options?.applicationServerKey
  if (!current) return true
  const bytes = new Uint8Array(current)
  return bytes.length === key.length && bytes.every((byte, i) => byte === key[i])
}

function tokenOf(subscription: PushSubscription): string | null {
  const { endpoint, keys } = subscription.toJSON()
  const p256dh = keys?.p256dh
  const auth = keys?.auth
  if (!endpoint || !p256dh || !auth) return null
  const token = JSON.stringify({ endpoint, keys: { p256dh, auth } })
  return token.length <= WEB_TOKEN_MAX ? token : null
}

async function rememberWebToken(token: string | null): Promise<void> {
  try {
    if (token) await AsyncStorage.setItem(WEB_TOKEN_KEY, token)
    else await AsyncStorage.removeItem(WEB_TOKEN_KEY)
  } catch {
    // The copy only backs a slow startup; losing it is harmless.
  }
}

async function subscribeWeb(key: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const registration = await activeRegistration()
  if (!registration) throw new Error('service worker not active')
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && !usesKey(subscription, key)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  })
  return tokenOf(subscription)
}

async function unsubscribeWeb(): Promise<boolean> {
  const registration = await registerServiceWorker()
  const subscription = await registration?.pushManager.getSubscription()
  return subscription ? await subscription.unsubscribe() : true
}

export async function webAlertsTurnedOff(): Promise<boolean> {
  return (await AsyncStorage.getItem(WEB_ALERTS_OFF_KEY)) === '1'
}

async function dropWebSubscription(): Promise<null> {
  unsubscribeWeb().catch(() => {})
  await rememberWebToken(null)
  return null
}

// Resolves null only when there is definitely no token; throws when it could not be read.
async function readWebPushToken(): Promise<string | null> {
  const key = vapidKey()
  if (!key || webPushAvailability() !== 'ok' || Notification.permission !== 'granted') {
    if (typeof Notification !== 'undefined' && Notification.permission === 'denied') {
      await rememberWebToken(null)
    }
    return null
  }
  // Without this, a user who turned alerts off would be subscribed again on the next launch.
  if (await webAlertsTurnedOff()) return await dropWebSubscription()
  // An existing subscription can be read without waiting for the worker to install or activate.
  const existing = await navigator.serviceWorker.getRegistration('/')
  const subscription = await existing?.pushManager.getSubscription()
  const token =
    subscription && usesKey(subscription, key) ? tokenOf(subscription) : await subscribeWeb(key)
  // The user may have turned alerts off while a slow subscribe was still running.
  if (await webAlertsTurnedOff()) return await dropWebSubscription()
  await rememberWebToken(token)
  return token
}

async function webPushToken(): Promise<string | null> {
  try {
    return await readWebPushToken()
  } catch {
    return null
  }
}

async function webStartupPushToken(): Promise<StartupPushToken> {
  const reading = readWebPushToken()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), STARTUP_TOKEN_TIMEOUT_MS)
  })
  const settled = await Promise.race([
    reading.then(
      (token) => ({ token }),
      () => null,
    ),
    timedOut,
  ])
  clearTimeout(timer)
  if (settled) return { token: settled.token, late: null }

  // Unknown is not "none": resend the last token so a slow worker cannot wipe a good subscription.
  let last: string | null = null
  try {
    if (!(await webAlertsTurnedOff())) {
      last = await AsyncStorage.getItem(WEB_TOKEN_KEY)
    }
  } catch {
    last = null
  }
  const late = reading.then(
    (token) => (token === last ? null : { token }),
    () => null,
  )
  return { token: last, late }
}

function requestWebPermission(): Promise<NotificationPermission> {
  return new Promise((resolve, reject) => {
    // Older Safari only takes a callback and returns nothing.
    const result = Notification.requestPermission(resolve) as Promise<NotificationPermission> | undefined
    if (result) result.then(resolve, reject)
  })
}

export async function getWebPushState(): Promise<WebPushState> {
  const availability = webPushAvailability()
  if (availability !== 'ok') return availability
  try {
    if (Notification.permission === 'denied') return 'denied'
    const registration = await registerServiceWorker()
    if (!registration) return 'unsupported'
    return (await registration.pushManager.getSubscription()) ? 'on' : 'off'
  } catch {
    return 'unsupported'
  }
}

// Call straight from a tap: Safari only shows the prompt inside the user gesture.
export async function enableWebPush(): Promise<WebPushResult> {
  const availability = webPushAvailability()
  const key = vapidKey()
  if (availability !== 'ok' || !key) {
    return { ok: false, reason: availability === 'needs_install' ? 'needs_install' : 'unsupported' }
  }
  try {
    const permission = await requestWebPermission()
    if (permission === 'denied') return { ok: false, reason: 'denied' }
    if (permission !== 'granted') return { ok: false, reason: 'dismissed' }
    const token = await subscribeWeb(key)
    if (!token) return { ok: false, reason: 'failed' }
    await AsyncStorage.removeItem(WEB_ALERTS_OFF_KEY)
    await rememberWebToken(token)
    return { ok: true, token }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

export async function markWebAlertsOff(): Promise<void> {
  if (Platform.OS !== 'web') return
  try {
    await AsyncStorage.setItem(WEB_ALERTS_OFF_KEY, '1')
    await AsyncStorage.removeItem(WEB_TOKEN_KEY)
  } catch {
    // Storage can be unavailable in private modes; the unsubscribe still stands.
  }
}

export async function disableWebPush(): Promise<boolean> {
  if (Platform.OS !== 'web') return true
  await markWebAlertsOff()
  if (webPushAvailability() !== 'ok') return true
  try {
    return await unsubscribeWeb()
  } catch {
    return false
  }
}

export async function getStartupPushToken(): Promise<StartupPushToken> {
  if (Platform.OS === 'web') return await webStartupPushToken()
  return { token: await getPushToken(), late: null }
}

export async function getPushToken(): Promise<string | null> {
  if (Platform.OS === 'web') return await webPushToken()
  if (!Device.isDevice) return null

  const current = await Notifications.getPermissionsAsync()
  const granted =
    current.granted || (await Notifications.requestPermissionsAsync()).granted
  if (!granted) return null

  const projectId = Constants.expoConfig?.extra?.eas?.projectId
  if (!projectId) return null

  try {
    const token = await Notifications.getExpoPushTokenAsync({ projectId })
    return token.data
  } catch {
    return null
  }
}

export async function setupNotificationHandling(): Promise<void> {
  if (Platform.OS === 'web') return
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.alerts, {
    name: 'Nearby free items',
    importance: AndroidImportance.HIGH,
  })
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.nudges, {
    name: 'Is it still there?',
    importance: AndroidImportance.DEFAULT,
  })

  await Notifications.setNotificationCategoryAsync(NUDGE_CATEGORY_ID, [
    {
      identifier: NUDGE_ACTIONS.yes,
      buttonTitle: 'Still there',
      options: { opensAppToForeground: true },
    },
    {
      identifier: NUDGE_ACTIONS.no,
      buttonTitle: 'Gone',
      options: { opensAppToForeground: true },
    },
  ])

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  })
}

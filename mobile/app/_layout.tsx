import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import * as Notifications from 'expo-notifications'
import { Stack, useRootNavigationState, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { NUDGE_ACTIONS, type PushData } from '@/contracts'
import { ensureSession, respondNudge, updateMyLocation } from '@/lib/api'
import { errorMessage, isServerError } from '@/lib/apiError'
import { prepareDeviceTrust } from '@/lib/deviceTrust'
import { getFix } from '@/lib/location'
import {
  getStartupPushToken,
  webAlertsTurnedOff,
  registerServiceWorker,
  setupNotificationHandling,
} from '@/lib/notifications'
import { registerWithPushToken } from '@/lib/registration'
import { supabase } from '@/lib/supabase'
import { notify } from '@/ui/notify'
import { theme } from '@/ui/theme'

const WELCOME_DONE_KEY = 'curb.welcomeDone'

type Destination = '/banned' | '/welcome' | null

async function registerThisDevice(): Promise<Destination> {
  const authUserId = await ensureSession()
  await prepareDeviceTrust()
  await setupNotificationHandling()
  if (Platform.OS === 'web') void registerServiceWorker()
  const push = await getStartupPushToken()
  const result = await registerWithPushToken(authUserId, push.token)
  if (result.status === 'banned') return '/banned'
  push.late?.then(async (update) => {
    if (!update) return
    try {
      // The session may be gone or replaced (Delete my data), or alerts turned off, by now.
      const current = (await supabase.auth.getSession()).data.session?.user.id
      if (current !== authUserId) return
      if (update.token && (await webAlertsTurnedOff())) return
      await registerWithPushToken(authUserId, update.token)
    } catch {
      // The next launch sends the token again.
    }
  })
  const welcomeDone = await AsyncStorage.getItem(WELCOME_DONE_KEY)
  return welcomeDone ? null : '/welcome'
}

async function refreshLocation(): Promise<void> {
  try {
    if (Platform.OS === 'web' && !(await Location.getForegroundPermissionsAsync()).granted) return
    const fix = await getFix()
    await updateMyLocation({ p_lat: fix.lat, p_lng: fix.lng })
  } catch {
    // Location is optional here; the feed explains missing permission.
  }
}

function readPushData(response: Notifications.NotificationResponse): PushData | null {
  const data = response.notification.request.content.data
  if (typeof data?.postId !== 'string') return null
  if (data.type === 'new_post' || data.type === 'nudge') {
    return { type: data.type, postId: data.postId }
  }
  return null
}

async function answerNudge(postId: string, stillThere: boolean): Promise<void> {
  try {
    await respondNudge({ p_post_id: postId, p_still_there: stillThere })
    notify(stillThere ? 'Thanks, it stays up.' : "Thanks, it's off the list.")
  } catch {
    notify('Something went wrong', 'Please try again from the post.')
  }
}

export default function RootLayout() {
  const router = useRouter()
  const navigationKey = useRootNavigationState()?.key
  const [run, setRun] = useState(0)
  const [ready, setReady] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const destination = useRef<Destination>(null)
  const launchResponseKey = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    registerThisDevice().then(
      (next) => {
        if (cancelled) return
        destination.current = next
        setReady(true)
      },
      (error) => {
        if (cancelled) return
        setFailure(isServerError(error) ? errorMessage(error) : 'Check your connection.')
      },
    )
    return () => {
      cancelled = true
    }
  }, [run])

  function restart() {
    setReady(false)
    setFailure(null)
    setRun((n) => n + 1)
  }

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') restart()
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!ready || !navigationKey || !destination.current) return
    router.replace(destination.current)
    destination.current = null
  }, [ready, navigationKey, router])

  useEffect(() => {
    if (!ready) return
    refreshLocation()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshLocation()
    })
    return () => sub.remove()
  }, [ready])

  const handleResponse = useCallback(
    (response: Notifications.NotificationResponse) => {
      const push = readPushData(response)
      if (!push) return
      const action = response.actionIdentifier
      if (push.type === 'nudge' && action === NUDGE_ACTIONS.yes) {
        answerNudge(push.postId, true)
      } else if (push.type === 'nudge' && action === NUDGE_ACTIONS.no) {
        answerNudge(push.postId, false)
      } else if (action === Notifications.DEFAULT_ACTION_IDENTIFIER) {
        router.push(`/post/${push.postId}`)
      }
    },
    [router],
  )

  useEffect(() => {
    if (!ready || !navigationKey || Platform.OS === 'web') return
    const launch = Notifications.getLastNotificationResponse()
    if (launch) {
      launchResponseKey.current = `${launch.notification.request.identifier}:${launch.actionIdentifier}`
      Notifications.clearLastNotificationResponse()
      handleResponse(launch)
    }
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const key = `${response.notification.request.identifier}:${response.actionIdentifier}`
      if (key === launchResponseKey.current) {
        launchResponseKey.current = null
        return
      }
      handleResponse(response)
    })
    return () => sub.remove()
  }, [ready, navigationKey, handleResponse])

  if (failure) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>Couldn&apos;t start Curb. {failure}</Text>
        <Pressable style={styles.button} onPress={restart}>
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    )
  }

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.accent} size="large" />
      </View>
    )
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.bg },
        headerTintColor: theme.accent,
        headerTitleStyle: { color: theme.text },
        contentStyle: { backgroundColor: theme.bg },
      }}
    >
      <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="banned" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="settings" options={{ title: 'Settings' }} />
    </Stack>
  )
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.bg,
    padding: theme.pad,
    gap: theme.pad,
  },
  message: { color: theme.text, fontSize: 16, textAlign: 'center' },
  button: {
    minHeight: theme.tapMin,
    paddingHorizontal: 28,
    borderRadius: theme.radius,
    backgroundColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: theme.onAccent, fontSize: 17, fontWeight: '600' },
})

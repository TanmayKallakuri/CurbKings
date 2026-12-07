import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import { AndroidImportance } from 'expo-notifications'
import { Platform } from 'react-native'
import { ANDROID_CHANNELS, NUDGE_ACTIONS, NUDGE_CATEGORY_ID } from '@/contracts'

export async function getPushToken(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null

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

import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useRef, useState } from 'react'
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native'
import { CATEGORIES, CATEGORY_NOUN, LIMITS, type Category } from '@/contracts'
import { deleteMyData, ensureSession, myDevice, updateMySettings } from '@/lib/api'
import {
  disableWebPush,
  enableWebPush,
  getWebPushState,
  markWebAlertsOff,
  type WebPushFailure,
  type WebPushState,
} from '@/lib/notifications'
import { registerWithPushToken } from '@/lib/registration'
import { supabase } from '@/lib/supabase'
import { confirm, notify } from '@/ui/notify'
import { theme } from '@/ui/theme'

type Settings = { radiusM: number; categories: Category[]; notifyEnabled: boolean }

const METERS_PER_MILE = 1609.344

function radiusLabel(meters: number): string {
  return `${Math.round((meters / METERS_PER_MILE) * 4) / 4} mi`
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const WEB_STATE_TEXT: Record<Exclude<WebPushState, 'on' | 'off'>, string> = {
  needs_install:
    'To get alerts on iPhone, add Curb to your Home Screen: tap Share, then Add to Home Screen, and open Curb from there.',
  denied:
    "Alerts are blocked for this site. Allow notifications in your browser's site settings, then come back.",
  unsupported: "This browser doesn't support alerts.",
}

const WEB_FAILURE_TEXT: Record<Exclude<WebPushFailure, 'denied' | 'needs_install' | 'unsupported'>, string> = {
  dismissed: 'Alerts stay off until you allow notifications.',
  failed: "Couldn't turn on alerts. Check your connection and try again.",
}

const switchColors = { false: theme.border, true: theme.accent }
const webSwitchThumb = Platform.OS === 'web' ? { activeThumbColor: theme.card } : {}

export default function SettingsScreen() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [webState, setWebState] = useState<WebPushState | null>(null)
  const [webBusy, setWebBusy] = useState(false)
  const webToggling = useRef(false)
  const [webProblem, setWebProblem] = useState<string | null>(null)
  const contactEmail = process.env.EXPO_PUBLIC_CONTACT_EMAIL
  const privacyUrl = process.env.EXPO_PUBLIC_PRIVACY_URL

  useEffect(() => {
    myDevice().then(
      (device) =>
        setSettings({
          radiusM: device.radius_m,
          categories: device.categories,
          notifyEnabled: device.notify_enabled,
        }),
      () => setLoadFailed(true),
    )
  }, [])

  useEffect(() => {
    if (Platform.OS !== 'web') return
    let cancelled = false
    const refresh = () => {
      getWebPushState().then((state) => {
        if (!cancelled) setWebState(state)
      })
    }
    refresh()
    // The user may change the site's notification setting and come back.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh()
    })
    return () => {
      cancelled = true
      sub.remove()
    }
  }, [])

  async function save(next: Settings): Promise<boolean> {
    const previous = settings
    setSettings(next)
    try {
      await updateMySettings({
        p_radius_m: next.radiusM,
        p_categories: next.categories,
        p_notify_enabled: next.notifyEnabled,
      })
      return true
    } catch {
      setSettings(previous)
      notify("Couldn't save", 'Check your connection and try again.')
      return false
    }
  }

  async function turnWebAlertsOn(current: Settings) {
    // Must be the first call in the tap: Safari only prompts inside the user gesture.
    const result = await enableWebPush()
    if (!result.ok) {
      if (result.reason === 'dismissed' || result.reason === 'failed') {
        setWebProblem(WEB_FAILURE_TEXT[result.reason])
      }
      return
    }
    try {
      await registerWithPushToken(await ensureSession(), result.token)
    } catch {
      // The server never got the subscription, so drop it and leave the switch off.
      await disableWebPush()
      setWebProblem(WEB_FAILURE_TEXT.failed)
      return
    }
    if (await save({ ...current, notifyEnabled: true })) return
    await disableWebPush()
    try {
      await registerWithPushToken(await ensureSession(), null)
    } catch {
      // Alerts are still off on the server; the next launch sends the empty token again.
    }
  }

  async function turnWebAlertsOff(current: Settings) {
    if (!(await save({ ...current, notifyEnabled: false }))) return
    await disableWebPush()
    try {
      await registerWithPushToken(await ensureSession(), null)
    } catch {
      // Alerts are already off on the server; the next launch sends the empty token again.
    }
  }

  async function toggleWebAlerts(on: boolean) {
    if (!settings || webToggling.current) return
    webToggling.current = true
    setWebBusy(true)
    setWebProblem(null)
    try {
      await (on ? turnWebAlertsOn(settings) : turnWebAlertsOff(settings))
    } finally {
      setWebState(await getWebPushState())
      webToggling.current = false
      setWebBusy(false)
    }
  }

  function toggleCategory(category: Category, on: boolean) {
    if (!settings) return
    const categories = on
      ? CATEGORIES.filter((c) => c === category || settings.categories.includes(c))
      : settings.categories.filter((c) => c !== category)
    save({ ...settings, categories })
  }

  async function confirmDelete() {
    const confirmed = await confirm(
      'Delete my data?',
      'This removes your posts, photos and settings from Curb. It can\'t be undone.',
      'Delete',
    )
    if (confirmed) await runDelete()
  }

  async function runDelete() {
    try {
      await deleteMyData()
      // Unsubscribe and keep the opt-out past the clear, so the fresh device starts with alerts off.
      if (Platform.OS === 'web') await disableWebPush()
      await AsyncStorage.clear()
      await markWebAlertsOff()
      await supabase.auth.signOut({ scope: 'local' })
    } catch {
      notify("Couldn't delete", 'Check your connection and try again.')
    }
  }

  if (!settings) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{loadFailed ? "Couldn't load your settings." : 'Loading...'}</Text>
      </View>
    )
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Alerts</Text>
      {Platform.OS === 'web' ? (
        webState === 'on' || webState === 'off' ? (
          <>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Send me alerts</Text>
              <Switch
                value={settings.notifyEnabled && webState === 'on'}
                disabled={webBusy}
                trackColor={switchColors}
                {...webSwitchThumb}
                onValueChange={toggleWebAlerts}
              />
            </View>
            {webProblem ? <Text style={styles.muted}>{webProblem}</Text> : null}
            <Text style={styles.muted}>
              Alerts stop if you haven&apos;t opened Curb in 7 days.
            </Text>
          </>
        ) : webState ? (
          <Text style={styles.muted}>{WEB_STATE_TEXT[webState]}</Text>
        ) : null
      ) : (
        <>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Send me alerts</Text>
            <Switch
              value={settings.notifyEnabled}
              trackColor={switchColors}
              onValueChange={(notifyEnabled) => {
                save({ ...settings, notifyEnabled })
              }}
            />
          </View>
          <Text style={styles.muted}>
            Alerts stop if you haven&apos;t opened the app in 7 days.
          </Text>
        </>
      )}

      <Text style={styles.heading}>How far</Text>
      <View style={styles.chips}>
        {LIMITS.radiusOptionsM.map((meters) => {
          const selected = settings.radiusM === meters
          return (
            <Pressable
              key={meters}
              style={[styles.chip, selected && styles.chipSelected]}
              onPress={() => save({ ...settings, radiusM: meters })}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {radiusLabel(meters)}
              </Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={styles.heading}>What to alert me about</Text>
      {CATEGORIES.map((category) => (
        <View key={category} style={styles.row}>
          <Text style={styles.rowLabel}>{capitalize(CATEGORY_NOUN[category])}</Text>
          <Switch
            value={settings.categories.includes(category)}
            trackColor={switchColors}
            {...webSwitchThumb}
            onValueChange={(on) => toggleCategory(category, on)}
          />
        </View>
      ))}

      <Text style={styles.heading}>About</Text>
      {contactEmail ? <Text style={styles.muted}>Contact: {contactEmail}</Text> : null}
      {privacyUrl ? (
        <Pressable style={styles.link} onPress={() => Linking.openURL(privacyUrl)}>
          <Text style={styles.linkText}>Privacy policy</Text>
        </Pressable>
      ) : null}

      <Pressable style={styles.deleteButton} onPress={confirmDelete}>
        <Text style={styles.deleteText}>Delete my data</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { padding: theme.pad, gap: 10, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg },
  heading: { color: theme.text, fontSize: 20, fontWeight: '700', marginTop: theme.pad },
  muted: { color: theme.muted, fontSize: 15 },
  row: {
    minHeight: theme.tapMin,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: theme.card,
    borderRadius: theme.radius,
    paddingHorizontal: theme.pad,
  },
  rowLabel: { color: theme.text, fontSize: 17 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    minHeight: theme.tapMin,
    minWidth: 76,
    paddingHorizontal: 18,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: theme.accent, borderColor: theme.accent },
  chipText: { color: theme.text, fontSize: 17 },
  chipTextSelected: { color: theme.onAccent, fontWeight: '600' },
  link: { minHeight: theme.tapMin, justifyContent: 'center' },
  linkText: { color: theme.accent, fontSize: 17, textDecorationLine: 'underline' },
  deleteButton: {
    minHeight: theme.tapMin,
    marginTop: theme.pad * 2,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteText: { color: theme.danger, fontSize: 17, fontWeight: '600' },
})

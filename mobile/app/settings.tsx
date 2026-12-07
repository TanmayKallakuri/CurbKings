import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { CATEGORIES, CATEGORY_NOUN, LIMITS, type Category } from '@/contracts'
import { deleteMyData, myDevice, updateMySettings } from '@/lib/api'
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

const switchColors = { false: theme.border, true: theme.accent }
const webSwitchThumb = Platform.OS === 'web' ? { activeThumbColor: theme.card } : {}

export default function SettingsScreen() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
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

  async function save(next: Settings) {
    const previous = settings
    setSettings(next)
    try {
      await updateMySettings({
        p_radius_m: next.radiusM,
        p_categories: next.categories,
        p_notify_enabled: next.notifyEnabled,
      })
    } catch {
      setSettings(previous)
      notify("Couldn't save", 'Check your connection and try again.')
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
      await AsyncStorage.clear()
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
        <Text style={styles.muted}>Alerts aren&apos;t available in the web version yet.</Text>
      ) : (
        <>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Send me alerts</Text>
            <Switch
              value={settings.notifyEnabled}
              trackColor={switchColors}
              onValueChange={(notifyEnabled) => save({ ...settings, notifyEnabled })}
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

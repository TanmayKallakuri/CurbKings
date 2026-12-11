import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Location from 'expo-location'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native'
import { theme } from '@/ui/theme'

const RULES = [
  'Only post things that are free to take.',
  'No people, faces or house numbers in your photos.',
  'No junk, broken glass or anything hazardous.',
]

export default function Welcome() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const contactEmail = process.env.EXPO_PUBLIC_CONTACT_EMAIL

  async function onContinue() {
    setBusy(true)
    try {
      await Location.requestForegroundPermissionsAsync()
      if (Platform.OS !== 'web') await Notifications.requestPermissionsAsync()
    } finally {
      await AsyncStorage.setItem('curb.welcomeDone', '1')
      router.replace('/')
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Welcome to Curb</Text>
      <Text style={styles.lead}>Free stuff on the curb, near you. Three ground rules:</Text>
      {RULES.map((rule, i) => (
        <Text key={rule} style={styles.rule}>
          {i + 1}. {rule}
        </Text>
      ))}
      {contactEmail ? (
        <Text style={styles.contact}>Questions or problems? Write to {contactEmail}.</Text>
      ) : null}
      <Text style={styles.contact}>
        {Platform.OS === 'web'
          ? 'Next, Curb will ask for your location. You can turn on alerts in Settings.'
          : 'Next, Curb will ask for your location and permission to send alerts.'}
      </Text>
      <Pressable
        style={[styles.button, busy && styles.disabled]}
        disabled={busy}
        onPress={onContinue}
      >
        <Text style={styles.buttonText}>Got it</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: theme.pad * 1.5, gap: theme.pad },
  title: { color: theme.text, fontSize: 30, fontWeight: '700' },
  lead: { color: theme.muted, fontSize: 17 },
  rule: {
    color: theme.text,
    fontSize: 18,
    backgroundColor: theme.card,
    borderRadius: theme.radius,
    padding: theme.pad,
    overflow: 'hidden',
  },
  contact: { color: theme.muted, fontSize: 15 },
  button: {
    minHeight: theme.tapMin + 4,
    borderRadius: theme.radius,
    backgroundColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.6 },
  buttonText: { color: theme.onAccent, fontSize: 18, fontWeight: '600' },
})

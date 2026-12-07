import { useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { myDevice } from '@/lib/api'
import { theme } from '@/ui/theme'

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

export default function Banned() {
  const [bannedUntil, setBannedUntil] = useState<string | null>(null)
  const contactEmail = process.env.EXPO_PUBLIC_CONTACT_EMAIL

  useEffect(() => {
    myDevice().then(
      (device) => setBannedUntil(device.banned_until),
      () => setBannedUntil(null),
    )
  }, [])

  return (
    <View style={styles.container}>
      <Text style={styles.title}>This device can&apos;t post right now.</Text>
      {bannedUntil ? (
        <Text style={styles.body}>You can post again after {formatDate(bannedUntil)}.</Text>
      ) : null}
      {contactEmail ? (
        <Text style={styles.body}>If you think this is a mistake, write to {contactEmail}.</Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: theme.pad * 1.5,
    gap: theme.pad,
    backgroundColor: theme.bg,
  },
  title: { color: theme.text, fontSize: 26, fontWeight: '700' },
  body: { color: theme.muted, fontSize: 17 },
})

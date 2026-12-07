import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import { CATEGORY_NOUN, type NearbyPost } from '@/contracts'
import { theme } from './theme'

const METERS_PER_MILE = 1609.344

export function distanceLabel(meters: number): string {
  const miles = meters / METERS_PER_MILE
  if (miles < 0.1) return 'under 0.1 mi'
  return `${miles.toFixed(1)} mi`
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(hours / 24)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

type Props = {
  post: NearbyPost
  photoUrl: string | undefined
  onPress: () => void
}

export function PostCard({ post, photoUrl, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <Image source={photoUrl} style={styles.photo} contentFit="cover" />
      <View style={styles.body}>
        <Text style={styles.title}>{CATEGORY_NOUN[post.category]}</Text>
        <Text style={styles.meta}>
          {distanceLabel(post.distance_m)} · {timeAgo(post.created_at)}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.card,
    borderRadius: theme.radius,
    overflow: 'hidden',
    marginBottom: theme.pad,
  },
  pressed: { opacity: 0.85 },
  photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: theme.bg },
  body: { padding: theme.pad, gap: 4 },
  title: { fontSize: 20, fontWeight: '600', color: theme.text, textTransform: 'capitalize' },
  meta: { fontSize: 15, color: theme.muted },
})

import { useEffect, useState } from 'react'
import { Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { Image } from 'expo-image'
import {
  CATEGORY_NOUN,
  type NearbyPost,
  type NotHereResult,
  type NudgeResult,
  type ReportReason,
  type ReportResult,
} from '@/contracts'
import { markNotHere, nearbyPosts, photoUrls, reportPost, respondNudge } from '@/lib/api'
import { getFix } from '@/lib/location'
import { distanceLabel, timeAgo } from '@/ui/PostCard'
import { theme } from '@/ui/theme'

const NOT_HERE_MESSAGES: Record<NotHereResult, string> = {
  counted: 'Thanks. We noted it is not here.',
  removed: 'Thanks. This post has been taken down.',
  too_far: 'You need to be closer to say it is not here.',
  already_voted: 'You already said this is not here.',
  own_post: 'This is your post.',
  not_live: 'This post is no longer live.',
}

const NUDGE_MESSAGES: Record<NudgeResult, string> = {
  kept: 'Thanks. We will keep it up.',
  ended: 'Thanks. The post is closed.',
  not_yours: 'This is not your post.',
  not_live: 'This post is no longer live.',
}

const REPORT_MESSAGES: Record<ReportResult, string> = {
  reported: 'Thanks. We will take a look.',
  hidden: 'Thanks. This post has been hidden.',
  already_reported: 'You already reported this post.',
}

const REPORT_REASONS: { reason: ReportReason; label: string }[] = [
  { reason: 'unsafe', label: 'Unsafe or inappropriate' },
  { reason: 'not_free', label: 'Not actually free' },
  { reason: 'spam', label: 'Spam' },
  { reason: 'other', label: 'Something else' },
]

function mapsUrl(post: NearbyPost): string {
  const { display_lat: lat, display_lng: lng } = post
  return Platform.OS === 'android'
    ? `geo:${lat},${lng}?q=${lat},${lng}(Free%20stuff)`
    : `https://maps.apple.com/?ll=${lat},${lng}&q=Free%20stuff`
}

function parsePost(raw: string | undefined): NearbyPost | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as NearbyPost
  } catch {
    return null
  }
}

export default function PostDetail() {
  const params = useLocalSearchParams<{ id: string; post?: string; photoUrl?: string }>()
  const [post, setPost] = useState<NearbyPost | null>(() => parsePost(params.post))
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(params.photoUrl || undefined)
  const [loaded, setLoaded] = useState(post !== null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState(false)

  useEffect(() => {
    if (post) return
    let cancelled = false
    ;(async () => {
      try {
        const fix = await getFix()
        const found = (await nearbyPosts({ p_lat: fix.lat, p_lng: fix.lng })).find(
          (item) => item.id === params.id,
        )
        if (cancelled || !found) return
        const urls = await photoUrls([found.photo_path])
        if (cancelled) return
        setPhotoUrl(urls[found.photo_path])
        setPost(found)
      } catch {
        // falls through to the not-found message
      } finally {
        if (!cancelled) setLoaded(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [post, params.id])

  const run = async (action: () => Promise<string>) => {
    if (busy) return
    setBusy(true)
    try {
      setMessage(await action())
    } catch {
      setMessage('Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (!post) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Stack.Screen options={{ title: 'Freebie' }} />
        <Text style={styles.muted}>
          {loaded ? 'This post is no longer available.' : 'Loading...'}
        </Text>
      </View>
    )
  }

  const notHere = () =>
    run(async () => {
      const fix = await getFix()
      return NOT_HERE_MESSAGES[await markNotHere({ p_post_id: post.id, p_lat: fix.lat, p_lng: fix.lng })]
    })

  const report = (reason: ReportReason) => {
    setReporting(false)
    void run(async () => REPORT_MESSAGES[await reportPost({ p_post_id: post.id, p_reason: reason })])
  }

  const nudge = (stillThere: boolean) =>
    run(async () => NUDGE_MESSAGES[await respondNudge({ p_post_id: post.id, p_still_there: stillThere })])

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: CATEGORY_NOUN[post.category] }} />
      <Image source={photoUrl} style={styles.photo} contentFit="cover" />
      <Text style={styles.title}>{CATEGORY_NOUN[post.category]}</Text>
      <Text style={styles.muted}>
        {distanceLabel(post.distance_m)} · {timeAgo(post.created_at)}
      </Text>
      {message && <Text style={styles.message}>{message}</Text>}

      <Pressable style={styles.primary} onPress={() => Linking.openURL(mapsUrl(post))}>
        <Text style={styles.primaryText}>Open in Maps</Text>
      </Pressable>

      {post.is_mine ? (
        <>
          <Pressable
            style={[styles.secondary, busy && styles.disabled]}
            disabled={busy}
            onPress={() => nudge(true)}
          >
            <Text style={styles.secondaryText}>Still there</Text>
          </Pressable>
          <Pressable
            style={[styles.secondary, busy && styles.disabled]}
            disabled={busy}
            onPress={() => nudge(false)}
          >
            <Text style={styles.secondaryText}>Gone</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Pressable
            style={[styles.secondary, busy && styles.disabled]}
            disabled={busy}
            onPress={notHere}
          >
            <Text style={styles.secondaryText}>Not here</Text>
          </Pressable>
          <Pressable
            style={[styles.link, busy && styles.disabled]}
            disabled={busy}
            onPress={() => setReporting(true)}
          >
            <Text style={styles.linkText}>Report</Text>
          </Pressable>
        </>
      )}

      <Modal transparent animationType="slide" visible={reporting} onRequestClose={() => setReporting(false)}>
        <Pressable style={styles.backdrop} onPress={() => setReporting(false)}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Report this post</Text>
            {REPORT_REASONS.map(({ reason, label }) => (
              <Pressable key={reason} style={styles.sheetRow} onPress={() => report(reason)}>
                <Text style={styles.sheetText}>{label}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.sheetRow} onPress={() => setReporting(false)}>
              <Text style={[styles.sheetText, styles.muted]}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: theme.pad, gap: 12 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: theme.radius, backgroundColor: theme.card },
  title: { fontSize: 24, fontWeight: '700', color: theme.text, textTransform: 'capitalize' },
  muted: { fontSize: 16, color: theme.muted },
  message: { fontSize: 16, color: theme.text, backgroundColor: theme.card, padding: 12, borderRadius: theme.radius },
  primary: {
    minHeight: 54,
    borderRadius: theme.radius,
    backgroundColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryText: { color: '#FFFFFF', fontSize: 18, fontWeight: '600' },
  secondary: {
    minHeight: 54,
    borderRadius: theme.radius,
    borderWidth: 2,
    borderColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: theme.accent, fontSize: 18, fontWeight: '600' },
  link: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: theme.danger, fontSize: 16, fontWeight: '600' },
  disabled: { opacity: 0.5 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: theme.card, padding: theme.pad, paddingBottom: 32, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: theme.text, marginBottom: 8 },
  sheetRow: { minHeight: 52, justifyContent: 'center' },
  sheetText: { fontSize: 17, color: theme.text },
})

import { useCallback, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Stack, useFocusEffect, useRouter } from 'expo-router'
import * as Location from 'expo-location'
import type { NearbyPost } from '@/contracts'
import { nearbyPosts, photoUrls, updateMyLocation } from '@/lib/api'
import { getFix } from '@/lib/location'
import { PostCard } from '@/ui/PostCard'
import { theme } from '@/ui/theme'

type Status = 'loading' | 'ready' | 'denied' | 'error'

const RETRY_HINT = Platform.OS === 'web' ? 'Tap Refresh to try again.' : 'Pull down to try again.'

export default function Feed() {
  const router = useRouter()
  const [posts, setPosts] = useState<NearbyPost[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<Status>('loading')
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    try {
      let permission = await Location.getForegroundPermissionsAsync()
      if (!permission.granted && permission.canAskAgain) {
        permission = await Location.requestForegroundPermissionsAsync()
      }
      if (!permission.granted) {
        setStatus('denied')
        return
      }
      const fix = await getFix()
      await updateMyLocation({ p_lat: fix.lat, p_lng: fix.lng })
      const found = await nearbyPosts({ p_lat: fix.lat, p_lng: fix.lng })
      setUrls(await photoUrls(found.map((post) => post.photo_path)))
      setPosts(found)
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      void load()
    }, [load]),
  )

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const open = (post: NearbyPost) =>
    router.push({
      pathname: '/post/[id]',
      params: { id: post.id, post: JSON.stringify(post), photoUrl: urls[post.photo_path] ?? '' },
    })

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          title: 'Curb',
          headerLeft:
            Platform.OS === 'web'
              ? () => (
                  <Pressable
                    onPress={refresh}
                    disabled={refreshing}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh"
                    hitSlop={12}
                    style={styles.headerButton}
                  >
                    <Text style={styles.headerButtonText}>Refresh</Text>
                  </Pressable>
                )
              : undefined,
          headerRight: () => (
            <Pressable
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              hitSlop={12}
              style={styles.headerButton}
            >
              <Text style={styles.headerButtonText}>Settings</Text>
            </Pressable>
          ),
        }}
      />
      {status === 'denied' ? (
        <View style={styles.center}>
          <Text style={styles.message}>
            Curb needs your location to show freebies near you.
          </Text>
          {Platform.OS === 'web' ? (
            <Text style={styles.hint}>
              Allow location for this site in your browser settings, then tap Refresh.
            </Text>
          ) : (
            <Pressable style={styles.button} onPress={() => Linking.openSettings()}>
              <Text style={styles.buttonText}>Open settings</Text>
            </Pressable>
          )}
        </View>
      ) : status === 'loading' ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.accent} />
        </View>
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(post) => post.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.accent} />
          }
          renderItem={({ item }) => (
            <PostCard post={item} photoUrl={urls[item.photo_path]} onPress={() => open(item)} />
          )}
          ListEmptyComponent={
            <Text style={styles.message}>
              {status === 'error'
                ? `Couldn't load posts. ${RETRY_HINT}`
                : 'Nothing nearby right now.'}
            </Text>
          }
        />
      )}
      <Pressable
        onPress={() => router.push('/post/new')}
        accessibilityRole="button"
        accessibilityLabel="Post a freebie"
        style={({ pressed }) => [styles.camera, pressed && styles.cameraPressed]}
      >
        <View style={styles.cameraRing} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  list: { padding: theme.pad, paddingBottom: 140, flexGrow: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: theme.pad * 2, gap: 16 },
  message: { fontSize: 17, color: theme.muted, textAlign: 'center', marginTop: 48 },
  hint: { fontSize: 17, color: theme.muted, textAlign: 'center' },
  button: {
    backgroundColor: theme.accent,
    borderRadius: theme.radius,
    paddingVertical: 14,
    paddingHorizontal: 24,
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '600' },
  headerButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  headerButtonText: { fontSize: 16, color: theme.accent, fontWeight: '600' },
  camera: {
    position: 'absolute',
    bottom: 32,
    alignSelf: 'center',
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  cameraPressed: { opacity: 0.85 },
  cameraRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 4,
    borderColor: '#FFFFFF',
  },
})

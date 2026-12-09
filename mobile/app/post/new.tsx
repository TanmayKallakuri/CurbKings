import { useEffect, useRef, useState } from 'react'
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Location from 'expo-location'
import { Image } from 'expo-image'
import { LIMITS, type CreatePostRejectReason, type GeoFix } from '@/contracts'
import { createPost, ensureSession, uploadPhoto } from '@/lib/api'
import { errorMessage } from '@/lib/apiError'
import { getAttestation } from '@/lib/deviceTrust'
import { getFix } from '@/lib/location'
import { preparePhoto } from '@/lib/photo'
import { notify } from '@/ui/notify'
import { theme } from '@/ui/theme'

const REJECTION_MESSAGES: Record<CreatePostRejectReason, string> = {
  posting_paused: 'Posting is paused right now. Try again later.',
  banned: "This device can't post right now.",
  rate_limited: "You've posted a lot recently. Try again in a bit.",
  stale_capture: 'That photo is too old. Take a new one.',
  low_accuracy: "We couldn't pin your location. Step outside and try again.",
  location_mismatch: 'You moved too far from where you took the photo. Take a new one here.',
  mocked_location: 'Turn off location spoofing to post.',
  integrity_failed: "This device couldn't be verified.",
  bad_photo: 'Something went wrong with the photo. Take a new one.',
  unsafe_image: "That photo isn't allowed.",
  not_an_item: "We couldn't see an item in that photo. Try again with the item in frame.",
}

const FIX_WAIT_MS = 10_000

type Shot = { uri: string; capture: GeoFix }

async function fixWithinAccuracy(): Promise<GeoFix | null> {
  const deadline = Date.now() + FIX_WAIT_MS
  let fix = await getFix()
  while (fix.accuracyM > LIMITS.captureMaxAccuracyM && Date.now() < deadline) {
    fix = await getFix()
  }
  return fix.accuracyM > LIMITS.captureMaxAccuracyM ? null : fix
}

export default function NewPost() {
  const router = useRouter()
  const camera = useRef<CameraView>(null)
  const [cameraPermission, requestCameraPermission] = useCameraPermissions()
  const [locationPermission, requestLocationPermission] = Location.useForegroundPermissions()
  const [shot, setShot] = useState<Shot | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const ready = cameraPermission?.granted === true && locationPermission?.granted === true

  useEffect(() => {
    if (!ready) return
    getFix().catch(() => undefined)
  }, [ready])

  if (!cameraPermission || !locationPermission) return <View style={styles.screen} />

  if (!ready) {
    const blocked =
      (!cameraPermission.granted && !cameraPermission.canAskAgain) ||
      (!locationPermission.granted && !locationPermission.canAskAgain)
    const blockedOnWeb =
      Platform.OS === 'web' &&
      (cameraPermission.status === 'denied' || locationPermission.status === 'denied')
    return (
      <View style={[styles.screen, styles.center]}>
        <Text style={styles.message}>Curb needs the camera and your location to post.</Text>
        {blockedOnWeb ? (
          <Text style={styles.message}>
            Allow the camera and location for this site in your browser settings, then try again.
          </Text>
        ) : null}
        <Pressable
          style={styles.primary}
          onPress={async () => {
            if (blocked) return Linking.openSettings()
            if (!cameraPermission.granted) await requestCameraPermission()
            if (!locationPermission.granted) await requestLocationPermission()
          }}
        >
          <Text style={styles.primaryText}>{blocked ? 'Open settings' : 'Allow access'}</Text>
        </Pressable>
      </View>
    )
  }

  const takePhoto = async () => {
    if (busy || !camera.current) return
    setBusy(true)
    setNotice(null)
    try {
      const [picture, capture] = await Promise.all([
        camera.current.takePictureAsync({ exif: false, quality: 0.8 }),
        fixWithinAccuracy(),
      ])
      if (!capture) {
        setNotice(REJECTION_MESSAGES.low_accuracy)
        return
      }
      setShot({ uri: picture.uri, capture })
    } catch {
      setNotice('Something went wrong with the camera. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const postIt = async () => {
    if (busy || !shot) return
    setBusy(true)
    setNotice(null)
    try {
      const authUserId = await ensureSession()
      const prepared = await preparePhoto(shot.uri)
      const photoPath = await uploadPhoto(prepared, authUserId)
      const submit = await getFix()
      const attestation = await getAttestation('create-post', [
        authUserId,
        photoPath,
        shot.capture.at,
      ])
      const response = await createPost({ photoPath, capture: shot.capture, submit, attestation })
      if (response.ok) {
        notify('Posted', `Posted. ${response.notified} people nearby were alerted.`, () =>
          router.back(),
        )
        return
      }
      setNotice(REJECTION_MESSAGES[response.reason])
    } catch (error) {
      notify("Couldn't post", errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'New post' }} />
      {shot ? (
        <>
          <Image source={shot.uri} style={styles.fill} contentFit="cover" />
          <View style={styles.controls}>
            {notice && <Text style={styles.notice}>{notice}</Text>}
            <Pressable
              style={[styles.primary, busy && styles.disabled]}
              disabled={busy}
              onPress={postIt}
            >
              <Text style={styles.primaryText}>{busy ? 'Posting...' : 'Post it'}</Text>
            </Pressable>
            <Pressable
              style={[styles.secondary, busy && styles.disabled]}
              disabled={busy}
              onPress={() => {
                setShot(null)
                setNotice(null)
              }}
            >
              <Text style={styles.secondaryText}>Retake</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <CameraView ref={camera} style={styles.fill} facing="back" />
          <View style={styles.controls}>
            <Text style={styles.tip}>Frame the item, not the house.</Text>
            {notice && <Text style={styles.notice}>{notice}</Text>}
            <Pressable
              onPress={takePhoto}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              style={[styles.shutter, busy && styles.disabled]}
            >
              <View style={styles.shutterInner} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  center: { alignItems: 'center', justifyContent: 'center', padding: theme.pad * 2, gap: 16 },
  fill: { flex: 1 },
  message: { fontSize: 17, color: theme.muted, textAlign: 'center' },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: theme.pad,
    paddingBottom: 32,
    gap: 12,
    alignItems: 'center',
    backgroundColor: 'rgba(28,27,26,0.55)',
  },
  tip: { color: '#FFFFFF', fontSize: 16 },
  notice: { color: '#FFFFFF', fontSize: 16, textAlign: 'center' },
  shutter: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: theme.accent },
  primary: {
    alignSelf: 'stretch',
    minHeight: 54,
    borderRadius: theme.radius,
    backgroundColor: theme.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  primaryText: { color: '#FFFFFF', fontSize: 18, fontWeight: '600' },
  secondary: {
    alignSelf: 'stretch',
    minHeight: 54,
    borderRadius: theme.radius,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { color: '#FFFFFF', fontSize: 18, fontWeight: '600' },
  disabled: { opacity: 0.5 },
})

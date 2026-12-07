# NOTES-WS5b

## Docs check
- expo-image-manipulator 58.0.16: read the installed type definitions instead of web docs. `manipulateAsync` is deprecated; `preparePhoto` uses `ImageManipulator.manipulate(uri).renderAsync()` then `.resize()` and `ImageRef.saveAsync({ format: JPEG, compress })`. Needs two passes because the long edge is unknown until the image is rendered once. Images already at or under the max edge are not upscaled, only re-encoded.
- expo-camera: `CameraView` with `takePictureAsync({ exif: false, quality: 0.8 })`, `useCameraPermissions`. expo-location: `useForegroundPermissions`.

## Decisions and deviations
- Feed to detail: the tapped post and its signed photo URL are passed as route params (`post` as JSON, `photoUrl`). Detail refetches via `getFix` + `nearbyPosts` only if the param is missing or unparseable (e.g. opened from a push).
- Distance on the detail screen is the distance from the feed fetch, not refreshed.
- `distanceLabel` and `timeAgo` are exported from `PostCard.tsx` and reused by the detail screen (I own only the five files, so no separate util file).
- Report "action sheet" is a small bottom-sheet `Modal`, same on iOS and Android (`ActionSheetIOS` is iOS only and `Alert` buttons cap at three on Android).
- Four ReportReason labels in plain words: Unsafe or inappropriate / Not actually free / Spam / Something else.
- Maps: iOS `https://maps.apple.com/?ll=lat,lng&q=Free%20stuff` (opens Apple Maps); Android `geo:lat,lng?q=lat,lng(Free%20stuff)`. Both use the snapped display point.
- Camera: shutter takes the picture and a fresh fix in parallel; if accuracy is worse than `LIMITS.captureMaxAccuracyM`, keeps polling `getFix` until 10 s elapse, then shows the `low_accuracy` message and stays on the camera. A `getFix()` is also fired when the screen opens to warm GPS.
- Network or unexpected errors (not in the SPEC table) show "Something went wrong. Check your connection and try again." (post) or "Something went wrong. Try again." (detail). Copy is mine.
- Messages for `NotHereResult`, `NudgeResult` and `ReportResult` are mine (SPEC gives none).
- Success shows a native `Alert` titled "Posted" with the exact line; OK goes back to the feed, which reloads on focus.
- Feed asks for location permission if not yet decided; when denied it shows one line plus "Open settings".
- Header "Settings" is a text button set from `index.tsx` via `Stack.Screen` options (does not touch `_layout.tsx`).
- No code comments except one justifying an intentionally empty catch.

## Checks run (in mobile/)
- `npx tsc --noEmit`: no output (zero errors, whole project at the time of running).
- `npx eslint app/index.tsx app/post src/lib/photo.ts src/ui/PostCard.tsx`: no output (zero problems).
- `npx expo lint` full run not executed.

## Needs a real device (development build)
Camera preview and capture, location fixes and the 10 s accuracy wait, EXIF-free resize/JPEG output, upload, attestation (deviceTrust is another workstream's stub), create-post rejections, Maps deep links, Report sheet, Not here distance rule, Still there / Gone, pull to refresh and permission-denied states.

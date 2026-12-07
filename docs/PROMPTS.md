# Curb: Claude Code prompts, one per sub agent

How to use this file:

1. Make an empty repo called `curb`. Put the spec in it as `docs/SPEC.md` (the file `curb-app-spec.md` from this folder).
2. Run **WS0** alone and commit.
3. Run **WS1 to WS6** at the same time, each in its own branch or worktree. They own different files, so they should not collide.
4. Merge them, then run **WS7** alone.

Each prompt below is complete. Copy everything inside the box for one workstream and paste it into Claude Code.

---

## WS0. Foundation and contracts (run first, alone)

```
You are setting up the Curb repo. Curb is a Berkeley curbside freebie alert app: Expo (React Native) app plus a Supabase backend. The full spec is in docs/SPEC.md. Read sections 3, 4, 5, 12, 13, 16 and Appendix A before writing anything.

Your job is the foundation that every other sub agent builds on. Other agents will run in parallel after you, so every shared file and every stub you write is an interface they depend on. Match the spec names exactly.

Build exactly this:

1. Repo layout from SPEC section 3 (Repo layout).
2. shared/contracts.ts: copy Appendix A of the spec exactly, character for character.
3. scripts/sync-contracts.sh: copies shared/contracts.ts to mobile/src/contracts.ts and supabase/functions/_shared/contracts.ts, adding a first line comment "Generated from shared/contracts.ts. Do not edit." Make it executable and run it.
4. mobile/: a new Expo SDK 58 app with Expo Router and TypeScript (create-expo-app default template, then remove the example screens and components it ships with). Install with npx expo install: expo-dev-client, expo-constants, @supabase/supabase-js, @react-native-async-storage/async-storage, expo-camera, expo-location, expo-notifications, expo-device, expo-application, expo-crypto, expo-file-system, expo-image-manipulator, expo-image, @expo/app-integrity, base64-arraybuffer. Check each package's current docs (Context7) for required config plugins and permission strings, and set them in mobile/app.json: camera usage text "Curb uses the camera to photograph free items you post.", location usage text "Curb uses your location to show free items near you and to place your posts.", notifications plugin with Android channels configured in code later. Set ios.bundleIdentifier and android.package to app.curb.berkeley. Leave extra.eas.projectId as an empty string placeholder.
5. mobile/.env.example with the five EXPO_PUBLIC_ variables from SPEC section 13.
6. mobile/src/lib/supabase.ts: a single Supabase client using EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, AsyncStorage for auth persistence, autoRefreshToken on, detectSessionInUrl off. Follow the current supabase-js React Native setup from the docs.
7. mobile/src/lib/location.ts: export async function getFix(): Promise<GeoFix> using expo-location at high accuracy, returning lat, lng, accuracyM (coords.accuracy, or 9999 if null), mocked (location.mocked === true) and at (ISO string from the location timestamp). Also export function metersBetween(a: {lat:number,lng:number}, b: {lat:number,lng:number}): number (haversine).
8. mobile/src/lib/api.ts: thin typed wrappers, nothing more:
   ensureSession() signs in anonymously if there is no session and returns the auth user id.
   registerDevice(req: RegisterDeviceRequest): Promise<RegisterDeviceResponse> via supabase.functions.invoke(FUNCTIONS.registerDevice).
   createPost(req: CreatePostRequest): Promise<CreatePostResponse> via supabase.functions.invoke(FUNCTIONS.createPost).
   One function per entry in RPC (myDevice, updateMySettings, updateMyLocation, nearbyPosts, respondNudge, markNotHere, reportPost, deleteMyData) using supabase.rpc with the argument names in RpcArgs. myDevice returns the first row.
   uploadPhoto(localUri: string, authUserId: string): Promise<string> reads the file as base64 with expo-file-system, decodes with base64-arraybuffer, uploads to STORAGE_BUCKET at photoPathFor(authUserId, Crypto.randomUUID()) with contentType image/jpeg, returns the path.
   photoUrls(paths: string[]): Promise<Record<string,string>> using createSignedUrls with a 3600 second expiry.
   Every wrapper throws an Error with the Supabase error message on failure.
9. Stub files with the exact signatures from SPEC section 16 (Stub signatures WS0 writes): mobile/src/lib/deviceTrust.ts, mobile/src/lib/notifications.ts, mobile/src/lib/photo.ts, mobile/src/ui/theme.ts, supabase/functions/_shared/attestation.ts, _shared/push.ts, _shared/vision.ts, _shared/categories.ts, _shared/locationChecks.ts. Each stub body throws new Error('not implemented'), except theme.ts, which exports real values: accent #B4532A, text #1C1B1A, muted #6B6560, bg #FAF7F2, card #FFFFFF, danger #B3261E, radius 14, pad 16.
10. Placeholder screens so the router compiles: mobile/app/_layout.tsx (a Stack), index.tsx, welcome.tsx, settings.tsx, banned.tsx, post/new.tsx, post/[id].tsx, each rendering only its route name.
11. supabase/: run supabase init. In config.toml add function entries for register-device and create-post (verify_jwt true) and cron-tick (verify_jwt false). Create empty function folders with an index.ts that wraps Deno.serve with withSupabase from npm:@supabase/server@1 (auth 'user' for the first two, auth 'secret' for cron-tick) and returns 501. Add supabase/functions/.env.example listing the secrets in SPEC section 13.
12. A root README.md of at most 30 lines: what Curb is, the folder map, how to run sync-contracts, and the workstream order from SPEC section 16.

Checks before you finish: npx tsc passes in mobile/, deno check passes for every file in supabase/functions/, sync-contracts.sh produces identical copies.

Rules:
Keep code simple and readable. No extra libraries beyond the ones named. No comments that restate the code. No TODO notes except inside stubs.
Check current docs (Context7 if available) before using any library API, and use what the docs say if it differs from this prompt; note any difference in NOTES-WS0.md.
Do not create a Supabase cloud project, do not deploy, do not sign up for any service.
DO NOT add new features, only fix/implement what is specified.
When done, list what you built, the checks you ran and their results, and anything you could not do.
```

---

## WS1. Database (parallel)

```
You are the database sub agent for Curb, a Berkeley curbside freebie alert app on Supabase. The spec is docs/SPEC.md. Read sections 4, 8, 9, 10, 11 and 14 (Database), and Appendix A for the exact names.

You own only these files: supabase/migrations/*, supabase/seed.sql, supabase/tests/*. Do not touch anything else. Import nothing; SQL only. If you believe a contract name must change, stop and write the reason in NOTES-WS1.md instead of changing it.

Build exactly this, as ordered migrations:

1. 0001_extensions_and_tables.sql: extensions and every table and index in SPEC section 4 (Tables), exactly as written, plus enable row level security on every table. No client policies on any table. Create schema private.
2. 0002_private_helpers.sql: private.current_device() returns the devices row for auth.uid() or raises 'device_not_registered'; private.require_not_banned(device) raises 'banned' when banned_until > now(); private.is_live_photo(path text) security definer, as in SPEC section 4 (Storage). Grant usage on schema private and execute on is_live_photo to authenticated only.
3. 0003_client_rpcs.sql: my_device, update_my_settings, update_my_location, nearby_posts, respond_nudge, mark_not_here, report_post, delete_my_data, with the exact argument names and return values in the SPEC table "Client RPCs". All security definer, set search_path = '', fully qualified names, extensions.ST_ functions referenced by schema. Revoke execute from public and anon, grant to authenticated. Validate inputs and raise clear errors (invalid_radius, invalid_categories, invalid_reason).
4. 0004_internal_functions.sql: recent_post_counts, create_post_row, alert_targets, add_strike, posts_due_for_nudge, mark_nudge_sent, expire_posts, photos_to_delete, mark_photos_deleted, admin_confirm_report, admin_restore_post, exactly as in the SPEC table "Internal SQL functions". Revoke from public, anon and authenticated; grant to service_role. Read timing values from app_config, never hard code them.
5. 0005_storage.sql: the post-photos bucket (private, 3 MB limit, image/jpeg only) and the two storage.objects policies from SPEC section 4 (Storage). No update or delete policy.
6. 0006_cron.sql: schedule 'curb-cron-tick' every 15 minutes calling the cron-tick Edge Function with net.http_post, reading project_url and secret_key from vault.decrypted_secrets, following the current Supabase "Scheduling Edge Functions" docs. Do not create the vault secrets in a migration.
7. seed.sql: four devices around Berkeley (two near Telegraph and Dwight, one near Shattuck and Center, one about 2 km away near the Marina) with fixed uuids and auth users created the way the current Supabase local seeding docs recommend, plus two live posts. Keep it small.
8. supabase/tests/*.sql: pgTAP tests for every bullet in SPEC section 14 (Database). Use set local role authenticated and request.jwt.claims to act as a device.

Use geography for distance math and ST_DWithin for radius checks. Display point is ST_SnapToGrid(location::geometry, 0.001). Round distances to the nearest 50 m.

Checks before you finish: supabase db reset runs clean on a local stack and supabase test db passes. If you cannot run the local stack (no Docker), say so clearly and at least run every file through a SQL syntax check you can run.

Rules:
Keep SQL plain and readable. One function per job. No triggers unless a rule above needs one (none do). No comments that restate the code.
Check current Supabase and PostGIS docs (Context7 if available) before using any feature, and follow the docs if they differ from this prompt; record the difference in NOTES-WS1.md.
Do not create a Supabase cloud project or deploy anything.
DO NOT add new features, only fix/implement what is specified.
When done, list the migrations, the test results, and anything you could not run.
```

---

## WS2. Device trust (parallel)

```
You are the device trust sub agent for Curb, a Berkeley curbside freebie alert app (Expo app plus Supabase Edge Functions in Deno). The spec is docs/SPEC.md. Read sections 2, 5 (register-device), 10, 13 and Appendix A first.

You own only these files:
supabase/functions/_shared/googleAuth.ts
supabase/functions/_shared/deviceCheck.ts
supabase/functions/_shared/playIntegrity.ts
supabase/functions/_shared/attestation.ts (replace the stub, keep its exact signature)
supabase/functions/register-device/* 
mobile/modules/device-check/* (new local Expo module)
mobile/src/lib/deviceTrust.ts (replace the stub, keep its exact signatures)
Tests for the above under supabase/functions/tests/ named deviceTrust_*.test.ts
Do not edit contracts, api.ts, migrations or any other file. Import shared types from the contracts copy on your side. If a contract needs to change, stop and explain in NOTES-WS2.md.

Server side, build exactly this:
1. googleAuth.ts: getGoogleAccessToken(scope: string): Promise<string>. Reads GOOGLE_SERVICE_ACCOUNT_JSON, signs an RS256 JWT with npm:jose, exchanges it at the Google OAuth token endpoint, caches the token in memory until 60 seconds before expiry.
2. deviceCheck.ts: makeAppleJwt() (ES256, kid APPLE_DEVICECHECK_KEY_ID, iss APPLE_TEAM_ID, iat now, using npm:jose and APPLE_DEVICECHECK_PRIVATE_KEY), plus validateDeviceToken(token), queryTwoBits(token) returning { bit0, bit1, lastUpdateTime } or a "not found" result, and updateTwoBits(token, { bit0 }). Base URL is https://api.devicecheck.apple.com when APPLE_DEVICECHECK_ENV is production, else https://api.development.devicecheck.apple.com. Every request gets a fresh transaction_id and the current timestamp in milliseconds.
3. playIntegrity.ts: decodeIntegrityToken(token) using getGoogleAccessToken with the playintegrity scope and Google's decodeIntegrityToken endpoint for ANDROID_PACKAGE_NAME. Confirm the exact endpoint and response field names in current Google docs before writing this; the spec marks them unverified. Then checkVerdict(payload, expectedHash, now) that returns a reason string or null, checking requestPackageName, requestHash, timestampMillis within LIMITS.integrityMaxAgeSec, appRecognitionVerdict PLAY_RECOGNIZED, and deviceRecognitionVerdict containing MEETS_DEVICE_INTEGRITY.
4. attestation.ts verifyAttestation(input): computes the expected hash as lowercase hex SHA-256 of requestHashInput(action, parts). iOS: if device?.devicecheck_pending_ban, call updateTwoBits with bit0 true and return iosBanWritten true; else if action is register, call queryTwoBits and set iosBanned when bit0 is true and lastUpdateTime is the current or previous month (UTC); else call validateDeviceToken. Each iOS path uses its token exactly once. Android: decode and check the verdict, and compute hardwareHash as HMAC-SHA256 hex of androidId with DEVICE_HASH_PEPPER. Return ok false with a reason when a check fails. Never throw for a failed check; throw only for configuration errors (missing secrets).
5. register-device/index.ts, following SPEC section 5 (register-device) step by step. Use withSupabase auth 'user'; read the auth user id from ctx.userClaims; use ctx.supabaseAdmin for the devices and device_bans tables. INTEGRITY_MODE log means log the failed reason with console.warn and continue; enforce means return 403 { error: 'integrity_failed' }. Upsert by auth_user_id. Return RegisterDeviceResponse.
6. Deno tests: the request hash, the Apple JWT header and claims, checkVerdict with good and bad sample payloads, and the iOS month rule. No network calls in tests.

App side, build exactly this:
7. mobile/modules/device-check: a local Expo module (create it the way current Expo docs describe for local modules) exposing isSupported(): boolean and generateToken(): Promise<string> on iOS using DCDevice.current, returning the base64 token. On Android both functions throw, since they are never called there.
8. mobile/src/lib/deviceTrust.ts:
   prepareDeviceTrust(): on Android call prepareIntegrityTokenProviderAsync from @expo/app-integrity with EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER, once per app launch; on iOS do nothing.
   getAttestation(action, parts): on iOS return { platform: 'ios', deviceCheckToken } with a fresh token on every call; on Android compute the SHA-256 hex of requestHashInput(action, parts) with expo-crypto, call requestIntegrityCheckAsync, and return { platform: 'android', integrityToken, androidId: Application.getAndroidId() }.
   If the platform service is unavailable (simulator, emulator), return an attestation with an empty token string so the server can log it in log mode. Do not crash.

Checks before you finish: deno check and deno test pass for your files; npx tsc passes in mobile/. Say clearly that real DeviceCheck and Play Integrity calls can only be tested on real devices with real credentials, which you do not have.

Rules:
Keep code small and readable. No retry frameworks, no class hierarchies. No comments that restate the code. Never log tokens, keys or androidId values.
Check current docs (Context7 if available) for @expo/app-integrity, Expo local modules, expo-application, expo-crypto, jose and Supabase withSupabase before using them; follow the docs if they differ and note it in NOTES-WS2.md.
Do not create accounts, keys or cloud projects. Do not deploy.
DO NOT add new features, only fix/implement what is specified.
When done, list files, check results, and what still needs real devices or credentials.
```

---

## WS3. Post pipeline (parallel)

```
You are the post pipeline sub agent for Curb, a Berkeley curbside freebie alert app (Supabase Edge Functions in Deno). The spec is docs/SPEC.md. Read sections 5 (create-post), 6, 7 (New post alert), 9 and Appendix A first.

You own only these files:
supabase/functions/_shared/vision.ts (replace the stub, keep its signature)
supabase/functions/_shared/categories.ts (replace the stub, keep its signature)
supabase/functions/_shared/locationChecks.ts (replace the stub, keep its signature)
supabase/functions/create-post/*
supabase/functions/tests/post_*.test.ts and supabase/functions/tests/fixtures/vision_*.json
Do not edit contracts, attestation.ts, push.ts, migrations or anything else. You call verifyAttestation from _shared/attestation.ts and sendPush from _shared/push.ts by their stub signatures; other agents are writing them now. Call SQL only through the INTERNAL_RPC names with the InternalRpcArgs argument names. If a contract needs to change, stop and explain in NOTES-WS3.md.

Build exactly this:
1. locationChecks.ts checkLocation(capture, submit, now): returns mocked_location, stale_capture (capture.at older than LIMITS.captureMaxAgeSec or more than LIMITS.captureFutureSkewSec in the future), low_accuracy (capture.accuracyM above LIMITS.captureMaxAccuracyM), location_mismatch (haversine distance above LIMITS.captureToSubmitMaxM), or null, checked in that order.
2. vision.ts analyzePhoto(bytes): one POST to the Google Cloud Vision images:annotate endpoint with GOOGLE_VISION_API_KEY, base64 image content, features SAFE_SEARCH_DETECTION and LABEL_DETECTION with maxResults 10. Return VisionResult with unsafe computed by the rule in SPEC section 9. Confirm request and response shapes in current Google docs first.
3. categories.ts categoryFromLabels(labels): the map in SPEC section 9, case insensitive, skipping labels with score below LIMITS.visionMinLabelScore, first match in Vision's order wins, null when nothing matches.
4. create-post/index.ts: withSupabase auth 'user'. Follow SPEC section 5 (create-post) steps 1 to 11 in that order. Rejections return status 200 with { ok: false, reason }. Use ctx.supabaseAdmin for data and storage. Delete the photo from storage on unsafe_image and not_an_item. For the attestation, call verifyAttestation with action 'create-post', parts [authUserId, photoPath, capture.at] and the device row; when INTEGRITY_MODE is log, a failed result is logged and the request continues. Build alert messages exactly as SPEC section 7 says, using CATEGORY_NOUN for the title and distance_m from alert_targets converted to miles with one decimal (show "under 0.1 mi" below 0.1). Send in batches of 100 with sendPush and insert one notification_log row per target with the ticket id or the error. Return CreatePostResponse with notified equal to the number of ok tickets.
5. Deno tests: checkLocation edge cases, categoryFromLabels with saved fixtures (at least: couch, lamp, flyer, selfie, bicycle, plant on a curb), the unsafe rule for each likelihood boundary. Write the fixtures as small hand made Vision response JSON. No network in tests.

Checks before you finish: deno check and deno test pass for your files.

Rules:
Keep the function a straight line of steps, cheapest checks first, with early returns. No queues, no background jobs, no caching layers. No comments that restate the code. Never log photo bytes or tokens.
Check current docs (Context7 if available) for withSupabase and supabase-js storage before using them; follow the docs if they differ and note it in NOTES-WS3.md.
Do not deploy or create any cloud resource.
DO NOT add new features, only fix/implement what is specified.
When done, list files, check results, and anything you could not verify.
```

---

## WS4. Push and cron (parallel)

```
You are the push and cron sub agent for Curb, a Berkeley curbside freebie alert app (Supabase Edge Functions in Deno). The spec is docs/SPEC.md. Read sections 2 (Expo push notes), 5 (cron-tick), 7, 8 and Appendix A first.

You own only these files:
supabase/functions/_shared/push.ts (replace the stub, keep its signatures)
supabase/functions/cron-tick/*
supabase/functions/tests/push_*.test.ts
Do not edit contracts, migrations or anything else. Call SQL only through the INTERNAL_RPC names with the InternalRpcArgs argument names; the database agent is writing them now. If a contract needs to change, stop and explain in NOTES-WS4.md.

Build exactly this:
1. push.ts sendPush(messages): POST to the Expo push send endpoint in chunks of 100, JSON body, the headers Expo's docs list. Return one PushTicketResult per message in the same order; a failed HTTP request turns every message in that chunk into an error result with the message. Include details.error as error when Expo gives it.
2. push.ts fetchReceipts(ticketIds): POST to the Expo getReceipts endpoint in chunks of 300, merge results into one record keyed by ticket id. Confirm the current chunk limit in Expo docs and use it if it differs.
3. cron-tick/index.ts with withSupabase auth 'secret' and ctx.supabaseAdmin, running the four steps in SPEC section 5 (cron-tick), each in its own try block so one failure does not stop the rest. Nudge message exactly as SPEC section 7 (Nudge): title "Is the {CATEGORY_NOUN} still there?", body "Tap Yes to keep it up, or No to take it down.", categoryId NUDGE_CATEGORY_ID, channelId ANDROID_CHANNELS.nudges, data { type: 'nudge', postId }. Insert notification_log rows with kind 'nudge'. For receipts, set devices.push_token to null on DeviceNotRegistered and store other error text on the log row. For photos, remove through ctx.supabaseAdmin.storage in chunks of 100, then call mark_photos_deleted with the removed paths. Return JSON counts: expired, nudged, receiptsChecked, tokensCleared, photosDeleted, errors (array of step names that failed).
4. Deno tests for push.ts with a stubbed fetch: chunking at 100 and 300, order preserved, HTTP failure mapping.

Checks before you finish: deno check and deno test pass for your files.

Rules:
Keep it small: plain functions, no classes, no retry library. No comments that restate the code. Never log push tokens.
Check current docs (Context7 if available) for the Expo push API and withSupabase; follow the docs if they differ and note it in NOTES-WS4.md.
Do not deploy or schedule anything; the cron schedule is in the database agent's migration.
DO NOT add new features, only fix/implement what is specified.
When done, list files, check results, and anything you could not verify.
```

---

## WS5a. App shell, notifications and settings (parallel)

```
You are the app shell sub agent for Curb, a Berkeley curbside freebie alert app built with Expo SDK 58, Expo Router and TypeScript. The spec is docs/SPEC.md. Read sections 7, 10, 11, 12 and Appendix A first.

You own only these files:
mobile/app/_layout.tsx
mobile/app/welcome.tsx
mobile/app/settings.tsx
mobile/app/banned.tsx
mobile/src/lib/notifications.ts (replace the stub, keep its signatures)
mobile/src/ui/theme.ts (values already set; you may only add fields, never rename)
Do not edit contracts, api.ts, location.ts, deviceTrust.ts, the feed or post screens, or anything on the server. Use api.ts, location.ts and deviceTrust.ts by their signatures; other agents are filling in deviceTrust.ts now. If something you need is missing, stop and explain in NOTES-WS5a.md.

Build exactly this:
1. notifications.ts:
   getPushToken(): requests permission, returns null if denied or not a physical device (expo-device), else the Expo push token string using the EAS projectId from app config.
   setupNotificationHandling(): creates Android channels ANDROID_CHANNELS.alerts and ANDROID_CHANNELS.nudges, registers the category NUDGE_CATEGORY_ID with actions NUDGE_ACTIONS.yes ("Still there") and NUDGE_ACTIONS.no ("Gone"), both opensAppToForeground true, and sets a notification handler that shows banners in the foreground.
2. _layout.tsx: a Stack. Render a simple loading view until device registration finishes, so no screen calls an RPC before the device row exists. On mount: ensureSession, prepareDeviceTrust, setupNotificationHandling, getPushToken, getAttestation('register', [authUserId]), registerDevice. If status is banned, replace to /banned. If the welcome screen has never been completed (AsyncStorage flag curb.welcomeDone), replace to /welcome. On every foreground (AppState active) call getFix then updateMyLocation, ignoring failures quietly. Add one notification response listener: for data.type 'new_post' push to /post/[id]; for 'nudge' with actionIdentifier NUDGE_ACTIONS.yes or .no call respondNudge and show a short Alert ("Thanks, it stays up." or "Thanks, it's off the list."); a plain tap on a nudge pushes to /post/[id]. Also handle the response that launched the app from a killed state, the way current expo-notifications docs describe.
3. welcome.tsx: the three community rules and the contact email from SPEC section 12, then one "Got it" button that asks for location and notification permission, sets curb.welcomeDone, and goes to the feed.
4. settings.tsx: radius picker with labels 0.25 mi, 0.5 mi, 0.75 mi, 1 mi mapped to LIMITS.radiusOptionsM, category toggles for CATEGORIES using CATEGORY_NOUN, alerts on or off, all saved with updateMySettings and loaded with myDevice. A line telling the user that alerts stop if they have not opened the app in 7 days. Contact email and privacy policy link from env. "Delete my data" with a confirm Alert, then deleteMyData, sign out, clear AsyncStorage, and restart the flow.
5. banned.tsx: "This device can't post right now." plus the end date from myDevice and the contact email.

Style: use theme.ts only. Plain React Native components, no UI library. Large tap targets. No blue.

Checks before you finish: npx tsc and npx expo lint pass. State that push and integrity need a development build on a real device to test.

Rules:
Keep components short and readable. No state management library, no context providers beyond what Expo Router needs. No comments that restate the code.
Check current docs (Context7 if available) for expo-notifications, expo-router and expo-location before using them; follow the docs if they differ and note it in NOTES-WS5a.md.
DO NOT add new features, only fix/implement what is specified.
When done, list files, check results, and what needs a device to test.
```

---

## WS5b. Camera, feed and post screens (parallel)

```
You are the camera and feed sub agent for Curb, a Berkeley curbside freebie alert app built with Expo SDK 58, Expo Router and TypeScript. The spec is docs/SPEC.md. Read sections 6, 8, 11, 12 and Appendix A first.

You own only these files:
mobile/app/index.tsx
mobile/app/post/new.tsx
mobile/app/post/[id].tsx
mobile/src/lib/photo.ts (replace the stub, keep its signature)
mobile/src/ui/PostCard.tsx
Do not edit contracts, api.ts, location.ts, deviceTrust.ts, theme.ts, _layout.tsx, settings or anything on the server. Use them by their signatures; other agents are filling in deviceTrust.ts now. If something you need is missing, stop and explain in NOTES-WS5b.md.

Build exactly this:
1. photo.ts preparePhoto(uri): resize so the long edge is LIMITS.photoMaxEdgePx and save as JPEG at LIMITS.photoJpegQuality with expo-image-manipulator, return the new local uri. Check the current expo-image-manipulator API in the docs first, since it changed in recent SDKs.
2. index.tsx (feed): on focus get a fix with getFix, call updateMyLocation then nearbyPosts, fetch signed photo urls with photoUrls, render a FlatList of PostCard. Pull to refresh. Empty state "Nothing nearby right now." A large round camera button at the bottom that opens /post/new. A small settings button in the header that opens /settings. If location permission is denied, show one line explaining why location is needed and a button to open system settings.
3. PostCard.tsx: photo (expo-image), CATEGORY_NOUN, distance in miles with one decimal ("under 0.1 mi" below 0.1), time ago in plain words ("12 min ago"). Tap opens /post/[id].
4. post/new.tsx: CameraView from expo-camera, live camera only, no gallery access anywhere. Show the tip "Frame the item, not the house." Start getFix as soon as the screen opens. On shutter: takePictureAsync with exif false and quality 0.8, record the capture fix; if capture accuracy is above LIMITS.captureMaxAccuracyM, wait up to 10 seconds for a better fix before giving up with the low_accuracy message. Preview with "Post it" and "Retake". On "Post it": preparePhoto, uploadPhoto, getFix again for the submit fix, getAttestation('create-post', [authUserId, photoPath, capture.at]), createPost. On ok show "Posted. {notified} people nearby were alerted." and go back to the feed. On a rejection show the exact message from the SPEC section 12 table. Disable the button while posting.
5. post/[id].tsx: load the post from the last nearbyPosts result passed through route params, or refetch nearbyPosts and find it by id. Show photo, CATEGORY_NOUN, distance, time ago. "Open in Maps" opens the display point in Apple Maps on iOS and a geo: or Google Maps URL on Android. "Not here" calls getFix then markNotHere and shows a short message for each NotHereResult. "Report" opens an action sheet with the four ReportReason values in plain words, then reportPost. If is_mine is true, hide "Not here" and "Report" and show "Still there" and "Gone", which call respondNudge.

Style: use theme.ts only. Plain React Native components, no UI library, no maps library. Large tap targets. No blue.

Checks before you finish: npx tsc and npx expo lint pass. State that the camera and posting flow need a development build on a real device to test.

Rules:
Keep screens short and readable; pull small pieces into PostCard only. No state management library. No comments that restate the code.
Check current docs (Context7 if available) for expo-camera, expo-image, expo-image-manipulator and expo-router before using them; follow the docs if they differ and note it in NOTES-WS5b.md.
DO NOT add new features, only fix/implement what is specified.
When done, list files, check results, and what needs a device to test.
```

---

## WS6. Release kit (parallel)

```
You are the release sub agent for Curb, a Berkeley curbside freebie alert app (Expo app, Supabase backend, no user accounts). The spec is docs/SPEC.md. Read sections 2, 9, 10, 11, 14 and 15 first.

You own only these files:
mobile/eas.json
docs/privacy-policy.md
docs/store-listing.md
docs/release-checklist.md
docs/field-test.md
Do not edit any code or any other file.

Build exactly this:
1. mobile/eas.json with three build profiles: development (developmentClient true, internal distribution), preview (internal distribution, Android apk) and production (store builds, autoIncrement on). Check the current EAS Build docs for the exact format first.
2. docs/privacy-policy.md: a plain language privacy policy that says exactly what SPEC section 11 says is stored, why, and for how long, plus: no accounts, no ads, no tracking, no selling data, how to delete your data in the app, the contact email placeholder {CONTACT_EMAIL}, the operator name Tanmay Kallakuri, and an effective date placeholder. Under 900 words. No legal boilerplate beyond what the facts need.
3. docs/store-listing.md: App Store and Google Play text: name, subtitle (30 characters max), short description (80 characters max), full description (under 1,500 characters), keywords, category suggestion, the App Store privacy label answers and the Google Play Data safety answers that match SPEC section 11, and App Review notes covering no accounts, photo screening before anyone is notified, reporting, banning, and the contact email (guideline 1.2). Mark every character limit next to its field.
4. docs/release-checklist.md: SPEC section 15 turned into a checklist, including: Apple Developer Program and Play Console enrollment (say "check current fee"), DeviceCheck key creation, Google Cloud project with Play Integrity API and Vision API enabled, service account linked in Play Console, Vision API key restriction, Supabase production project, raising the anonymous sign-in per IP limit, Vault secrets for the cron, secrets list from SPEC section 13, switching INTEGRITY_MODE to enforce, resetting app_config timings, TestFlight internal testers, Play internal testing, hosting the privacy policy, and the 12 tester, 14 day closed test rule for personal Play accounts created after November 13, 2023.
5. docs/field-test.md: SPEC section 14 (Two phone field test) as a step by step script with a pass or fail column and the SQL snippets needed to set app_config timings and to ban or unban a test device.

Checks before you finish: every field length limit in store-listing.md is met (count the characters), eas.json is valid JSON.

Rules:
Write in plain English, short sentences, no marketing fluff, no emojis, no em dashes and no double dashes.
Check current Apple, Google and EAS docs for any limit or field name before writing it; if you cannot verify one, mark it "verify".
Do not create accounts, enroll in programs or submit anything.
DO NOT add new features, only fix/implement what is specified.
When done, list files and anything you marked verify.
```

---

## WS7. Integration and fix pass (run last, alone)

```
You are the integration sub agent for Curb, a Berkeley curbside freebie alert app (Expo SDK 58 app plus Supabase). The spec is docs/SPEC.md and is the source of truth. Workstreams WS0 to WS6 have been merged into this repo. Read the whole spec, then every NOTES-*.md file in the repo root.

Your job is to make the pieces fit, not to improve them.

Do exactly this:
1. Run scripts/sync-contracts.sh and confirm both copies match shared/contracts.ts.
2. Search for any remaining "not implemented" stubs and list them. Do not write them yourself unless they are a one line glue fix; otherwise report them.
3. Cross check names: every RPC and INTERNAL_RPC name and argument in contracts exists with the same signature in supabase/migrations; every column the Edge Functions read or write exists in the migrations; every api.ts wrapper matches a real RPC or function. Fix mismatches in the smallest way, preferring to change code to match the spec rather than changing the spec.
4. Resolve each NOTES-*.md item: apply the fix if it is a mismatch, or list it as a decision for Phoenix if it changes behavior.
5. Run all checks: supabase db reset and supabase test db (if Docker is available), deno check and deno test for supabase/functions, npx tsc and npx expo lint in mobile/. Fix failures.
6. If the local stack runs, serve the functions locally with INTEGRITY_MODE=log and a stub GOOGLE_VISION_API_KEY, and run one scripted create-post against the seed data with a fake Vision response, to prove the path from upload to notification_log works. Do not call real Apple, Google or Expo services.
7. Write docs/integration-report.md: what you fixed (file and one line each), checks and results, stubs still open, decisions for Phoenix.

Rules:
Smallest possible fixes. No refactors, no renames that are not mismatches, no new dependencies, no new files except the report.
Do not deploy, do not create cloud projects, do not send real push notifications.
DO NOT add new features, only fix/implement what is specified.
When done, summarize the report in ten lines or fewer.
```

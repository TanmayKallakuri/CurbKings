---
title: "Curb: Build Spec and Claude Code Prompts"
subtitle: "Curbside freebie alerts for Berkeley. Expo app, Supabase backend, sub agent build plan."
author: "Tanmay Kallakuri"
date: "December 7, 2026"
---

# 1. What we are building

Curb is a phone app for Berkeley. Someone walks past free stuff left on the curb, opens the app, takes a live photo, and people within walking range get a push alert a few seconds later. Nobody makes an account.

The decisions already made, in one place:

| Area | Decision |
|---|---|
| Platforms | iPhone and Android from one Expo (React Native) codebase |
| Accounts | None. The app signs in silently with a Supabase anonymous session |
| Posting | Live in-app camera only. No gallery uploads |
| Location check | GPS at capture and at submit must agree, be fresh and accurate, and not be mocked |
| Range | Default 1,200 m (about three quarters of a mile). Poster and receiver each have a radius. Alert only when the receiver is inside both |
| Categories | Receivers pick categories (furniture, kitchen and so on). The server labels each photo to set its category |
| Pin privacy | Exact location stays on the server. Clients only ever see a point snapped to a grid of about 100 m |
| Poster follow up | No "it's gone" notification to the poster. After a day the poster gets one nudge: "Is it still there?" Yes keeps it live. No takes it down. No answer means it expires at 48 hours |
| Finders | A finder can tap "Not here" once. Two distinct "Not here" taps from people standing near the spot take the post down |
| Moderation | Every photo is checked on the server before anyone is notified. Unsafe photos are blocked and the device gets a strike |
| Abuse | Device integrity checks (Apple DeviceCheck, Google Play Integrity), per device rate limits, strikes and bans that survive reinstall where the platform allows |
| Backend | Supabase: Postgres with PostGIS, Storage, Edge Functions, pg_cron |
| Rollout | Private pilot first (TestFlight, Play internal testing), then privacy policy, report button and store submission |

Working name in this document is Curb. Rename it in `app.json` whenever you like.

# 2. What I verified and what I did not

Checked against current docs on December 6 and 7, 2026:

- **Expo SDK 58** is current (released October 15, 2026, React Native 0.88). Build on it.
- **`@expo/app-integrity`** exists as an Expo SDK package. On Android it exposes `prepareIntegrityTokenProviderAsync(cloudProjectNumber)` and `requestIntegrityCheckAsync(requestHash)` (Play Integrity standard requests). On iOS it exposes App Attest (`isSupported`, `generateKeyAsync`, `attestKeyAsync`, `generateAssertionAsync`). It does **not** expose Apple's DeviceCheck token, so the plan includes a tiny local Expo module for that.
- **Apple DeviceCheck** gives two bits per device stored on Apple's servers (`query_two_bits`, `update_two_bits`, `validate_device_token`), authenticated with an ES256 JWT. `last_update_time` only has month precision (YYYY-MM). Apple says to treat each device token as single use.
- **Play Integrity device recall** (three bits per device that survive reinstall and factory reset) is real, but it is a **beta open only to apps with active Play Integrity and Google Play Billing integrations above usage thresholds**. A free app with no billing will not qualify. So on Android the ban that survives reinstall uses a keyed hash of `ANDROID_ID` instead (stable across reinstall for the same signing key, changes on factory reset). This is the one place the plan differs from what we talked about on the call.
- **Play Integrity verdict fields**: `requestDetails.requestPackageName`, `requestDetails.requestHash`, `requestDetails.timestampMillis`, `appIntegrity.appRecognitionVerdict` (`PLAY_RECOGNIZED` and others), `deviceIntegrity.deviceRecognitionVerdict` (array with `MEETS_DEVICE_INTEGRITY` by default).
- **Expo push**: `POST https://exp.host/--/api/v2/push/send`, up to 100 messages per request, returns tickets; check receipts at `/getReceipts` about 15 minutes later; receipts are cleared after 24 hours; `DeviceNotRegistered` means stop sending to that token. Messages support `categoryId` (action buttons) and `channelId` (Android).
- **expo-notifications** supports interactive categories via `setNotificationCategoryAsync`. Category ids must not contain `:` or `-`. In SDK 58, foreground notifications show by default unless the handler says otherwise.
- **expo-location** returns `mocked` on both Android and iOS.
- **expo-camera** `takePictureAsync` has `quality`, `exif` and `base64` options.
- **Supabase**: PostGIS `geography(Point)` with a GIST index and `ST_DWithin` for radius queries; anonymous sign-ins (rate limited to 30 per hour per IP by default, adjustable in the dashboard, which matters on campus Wi-Fi); Edge Functions written with `withSupabase` from `npm:@supabase/server@1` using `auth: 'user'` for app callers and `auth: 'secret'` for cron; pg_cron plus pg_net with Vault secrets to call a function on a schedule; React Native uploads to Storage use an `ArrayBuffer` from base64.
- **OpenAI moderation** (`omni-moderation-latest`) accepts images, but it does not name the object in the photo. **Google Cloud Vision** does both in one call (SafeSearch plus label detection), so the plan uses Vision. Each feature is billed as its own unit; the first 1,000 units per feature per month are free, which covers the pilot.
- **App Store guideline 1.2** (user generated content) requires: a filter for objectionable material, a way to report content with timely responses, a way to block abusive users, and published contact information.
- **Google Play**: personal developer accounts created after November 13, 2023 must run a closed test with at least 12 testers opted in for 14 continuous days before getting production access.

Not verified, so the prompts tell the agent to confirm before relying on it:

- The exact Play Integrity decode call (`POST https://playintegrity.googleapis.com/v1/{packageName}:decodeIntegrityToken` with an OAuth token) and its response wrapper field (`tokenPayloadExternal`). This is from general knowledge.
- Whether TestFlight builds use DeviceCheck's production endpoint. Plan assumes development endpoint for local debug builds and production for TestFlight and store builds.
- That `withSupabase({ auth: 'user' })` accepts anonymous sessions. It should, since anonymous users carry a normal authenticated JWT.
- The batch size limit for Expo `getReceipts`. The plan uses chunks of 300.
- Which Vision labels real curb photos produce. The category map in section 9 is a starting point to tune during the pilot.
- That re-encoding with `expo-image-manipulator` drops all EXIF. The plan also turns EXIF off at capture, so this is belt and braces.
- Current Apple Developer Program and Google Play Console fees.

# 3. Architecture

```
Phone (Expo app)
  Anonymous Supabase session
  Camera, location, push token, integrity token
      |
      | 1. upload photo to Storage (private bucket)
      | 2. call Edge Function create-post
      | 3. call SQL RPCs for feed, settings, nudge answers, reports
      v
Supabase
  Postgres + PostGIS        tables, RLS (no direct table access), RPCs
  Storage                   post-photos bucket (private)
  Edge Functions (Deno)     register-device, create-post, cron-tick
  pg_cron + pg_net          calls cron-tick every 15 minutes
      |
      +--> Apple DeviceCheck     validate token, read and write ban bit
      +--> Google Play Integrity decode token, check verdict
      +--> Google Cloud Vision   SafeSearch + labels
      +--> Expo Push Service     alerts and nudges, then receipts
```

Three rules keep it simple:

1. **The app never reads or writes a table directly.** RLS is on for every table with no client policies. The app only calls named SQL functions (RPCs) and two Edge Functions. That keeps the exact location and every device field on the server.
2. **Anything that talks to Apple, Google or Expo runs in an Edge Function.** Anything that is plain data logic runs in SQL.
3. **No realtime, no maps SDK, no background location.** The feed refreshes on open and on pull. "Open in Maps" hands the snapped point to Apple Maps or Google Maps.

## Repo layout

```
curb/
  docs/SPEC.md                      this document
  shared/contracts.ts               the single source of shared types and names
  scripts/sync-contracts.sh         copies contracts into mobile and supabase
  mobile/                           Expo app (SDK 58, Expo Router, TypeScript)
    app/                            screens
    src/contracts.ts                synced copy, never edited by hand
    src/lib/                        supabase client, api wrappers, helpers
    modules/device-check/           local Expo module (iOS DeviceCheck token)
  supabase/
    config.toml
    migrations/
    seed.sql
    tests/                          pgTAP tests
    functions/
      _shared/                      contracts copy, auth helpers, vision, push
      register-device/
      create-post/
      cron-tick/
```

# 4. Data model

All tables live in `public`, all have RLS enabled, and none has a policy for `anon` or `authenticated`. Helper functions live in a `private` schema. Every RPC is `security definer` with `set search_path = ''` and uses fully qualified names.

## Tables

```sql
create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.app_config (
  id int primary key default 1 check (id = 1),
  posting_enabled boolean not null default true,
  nudge_after_minutes int not null default 1440,
  expire_after_minutes int not null default 2880,
  max_lifetime_minutes int not null default 10080,
  photo_retention_minutes int not null default 4320
);
insert into public.app_config default values;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  hardware_hash text,
  push_token text,
  app_version text,
  notify_enabled boolean not null default true,
  radius_m int not null default 1200 check (radius_m between 200 and 1600),
  categories text[] not null default array['furniture','electronics','kitchen',
    'books','clothing','decor','sports','kids','plants','other'],
  alert_location extensions.geography(Point, 4326),
  alert_location_at timestamptz,
  strikes int not null default 0,
  banned_until timestamptz,
  devicecheck_pending_ban boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index devices_alert_location_idx on public.devices using gist (alert_location);
create index devices_hardware_hash_idx on public.devices (hardware_hash);

create table public.device_bans (
  hardware_hash text primary key,
  banned_until timestamptz not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  photo_path text not null unique,
  category text not null,
  labels text[] not null default '{}',
  location extensions.geography(Point, 4326) not null,
  radius_m int not null,
  status text not null default 'live'
    check (status in ('live', 'gone', 'expired', 'hidden')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz not null default now(),
  nudge_due_at timestamptz not null,
  nudge_sent_at timestamptz,
  expires_at timestamptz not null,
  ended_at timestamptz,
  not_here_count int not null default 0,
  report_count int not null default 0,
  photo_deleted_at timestamptz
);
create index posts_location_idx on public.posts using gist (location);
create index posts_status_expires_idx on public.posts (status, expires_at);
create index posts_device_created_idx on public.posts (device_id, created_at);

create table public.not_here_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, device_id)
);

create table public.reports (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  reason text not null check (reason in ('unsafe', 'not_free', 'spam', 'other')),
  created_at timestamptz not null default now(),
  unique (post_id, device_id)
);

create table public.notification_log (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  kind text not null check (kind in ('alert', 'nudge')),
  ticket_id text,
  error text,
  sent_at timestamptz not null default now(),
  receipt_checked_at timestamptz
);
create unique index notification_log_one_alert
  on public.notification_log (post_id, device_id) where kind = 'alert';
create index notification_log_device_sent_idx
  on public.notification_log (device_id, kind, sent_at);

create table public.moderation_events (
  id bigint generated always as identity primary key,
  device_id uuid references public.devices(id) on delete set null,
  photo_path text not null,
  decision text not null check (decision in ('allowed', 'unsafe', 'not_an_item')),
  safe_search jsonb,
  labels text[] not null default '{}',
  created_at timestamptz not null default now()
);
```

Every table above gets `alter table ... enable row level security;` and no policies.

## Storage

- Bucket `post-photos`, private, `file_size_limit` 3 MB, allowed MIME type `image/jpeg`.
- Object path: `{auth_user_id}/{uuid}.jpg`.
- Insert policy for `authenticated`: `bucket_id = 'post-photos' and (storage.foldername(name))[1] = (select auth.uid())::text`.
- Select policy for `authenticated`: `bucket_id = 'post-photos' and private.is_live_photo(name)`. `private.is_live_photo(path text)` is a `security definer` function returning true when a post with that `photo_path` has `status = 'live'`. It has to be security definer because `posts` has RLS with no client policy.
- No update or delete policy for clients. Deletes happen through the Storage API from `cron-tick` and `create-post` with the secret key. Never delete rows from `storage.objects` with SQL.

## Client RPCs (granted to `authenticated` only)

Each one finds the caller's device with `private.current_device()` (the `devices` row where `auth_user_id = auth.uid()`). If there is no row, it raises `device_not_registered`. Write RPCs also raise `banned` when `banned_until > now()`.

| RPC | Arguments | Returns | Behavior |
|---|---|---|---|
| `my_device` | none | one row: `device_id, status, banned_until, notify_enabled, radius_m, categories, strikes` | `status` is `banned` when `banned_until > now()`, else `ok`. Allowed for banned devices |
| `update_my_settings` | `p_radius_m int, p_categories text[], p_notify_enabled boolean` | `void` | Radius must be one of 400, 800, 1200, 1600. Categories must be a non-empty subset of the ten categories |
| `update_my_location` | `p_lat float8, p_lng float8` | `void` | Sets `alert_location` and `alert_location_at = now()`, `last_seen_at = now()` |
| `nearby_posts` | `p_lat float8, p_lng float8` | set of `id, category, photo_path, display_lat, display_lng, distance_m, created_at, is_mine` | Live posts where `ST_DWithin(post.location, caller point, least(post.radius_m, device.radius_m))`, minus posts the caller already marked "Not here". Display point is `ST_SnapToGrid(location::geometry, 0.001)`. `distance_m` is measured from the display point and rounded to the nearest 50. Newest first, limit 50. Allowed for banned devices only if you want them to browse; the plan says yes |
| `respond_nudge` | `p_post_id uuid, p_still_there boolean` | `text` (`kept`, `ended`, `not_yours`, `not_live`) | Only the poster's device. Yes: `confirmed_at = now()`, `nudge_due_at = now() + nudge_after_minutes`, `nudge_sent_at = null`, `expires_at = least(now() + expire_after_minutes, created_at + max_lifetime_minutes)`. No: `status = 'gone'`, `ended_at = now()` |
| `mark_not_here` | `p_post_id uuid, p_lat float8, p_lng float8` | `text` (`counted`, `removed`, `too_far`, `already_voted`, `own_post`, `not_live`) | Caller must be within 200 m of the exact location. One vote per device. At 2 votes the post becomes `gone`. The poster is not notified |
| `report_post` | `p_post_id uuid, p_reason text` | `text` (`reported`, `hidden`, `already_reported`) | One report per device per post. At 3 reports the post becomes `hidden` until reviewed |
| `delete_my_data` | none | `void` | Deletes the caller's `devices` row (cascades to posts, votes, reports, logs). If the device is banned and has a `hardware_hash`, the `device_bans` row stays. Photos are removed by the next `cron-tick` |

## Internal SQL functions (granted to `service_role` only)

These are the interface between the database workstream and the Edge Function workstreams. Names and arguments are fixed in `shared/contracts.ts`.

| Function | Arguments | Returns | Behavior |
|---|---|---|---|
| `recent_post_counts` | `p_device_id uuid, p_hardware_hash text` | `last_hour int, last_day int` | Counts posts by this device, plus by any device with the same non-null `hardware_hash` |
| `create_post_row` | `p_device_id uuid, p_photo_path text, p_category text, p_labels text[], p_lat float8, p_lng float8` | `uuid` | Inserts a live post. `radius_m` comes from the poster's device. Timings come from `app_config` |
| `alert_targets` | `p_post_id uuid` | set of `device_id uuid, push_token text, distance_m int` | `distance_m` is from the device's alert location to the snapped display point, rounded to the nearest 50. Devices that are not the poster, not banned, `notify_enabled`, have a push token, `alert_location_at` within 7 days, subscribe to the post's category, are inside `least(post.radius_m, device.radius_m)`, and have had fewer than 6 alerts in the last hour. Limit 500 |
| `add_strike` | `p_device_id uuid, p_reason text` | `boolean` (true when this strike banned the device) | Adds a strike. At 3 strikes: `banned_until = now() + 30 days`, hides the device's live posts, upserts `device_bans` when there is a `hardware_hash`, sets `devicecheck_pending_ban = true` on iOS |
| `posts_due_for_nudge` | none | set of `post_id, device_id, push_token, category` | Live posts with `nudge_due_at <= now()` and `nudge_sent_at is null`, whose poster has a push token and notifications on |
| `mark_nudge_sent` | `p_post_id uuid` | `void` | Sets `nudge_sent_at = now()` |
| `expire_posts` | none | `int` | Sets `status = 'expired'`, `ended_at = now()` for live posts past `expires_at` or past `created_at + max_lifetime_minutes` |
| `photos_to_delete` | none | set of `photo_path text` | Ended posts older than `photo_retention_minutes` with `photo_deleted_at is null`, plus objects in `storage.objects` for this bucket older than 24 hours that no post references |
| `mark_photos_deleted` | `p_paths text[]` | `void` | Sets `photo_deleted_at = now()` where it matches |
| `admin_confirm_report` | `p_post_id uuid` | `boolean` | For you to run from the SQL editor: keeps the post hidden and calls `add_strike` on the poster |
| `admin_restore_post` | `p_post_id uuid` | `void` | Sets a hidden post back to live and clears its reports |

## Schedule

A migration schedules `cron-tick` every 15 minutes with `cron.schedule` and `net.http_post`, reading `project_url` and `secret_key` from Vault. You create those two Vault secrets once by hand in the SQL editor (not in a migration):

```sql
select vault.create_secret('https://YOUR-REF.supabase.co', 'project_url');
select vault.create_secret('YOUR_SECRET_KEY', 'secret_key');
```

# 5. Edge Functions

All three use `withSupabase` from `npm:@supabase/server@1`.

## register-device (`auth: 'user'`)

Called on every app launch after the anonymous session exists.

Request `RegisterDeviceRequest`, response `RegisterDeviceResponse` (see contracts).

1. Verify the attestation for action `register` with hash parts `[authUserId]`.
   - iOS: if the caller's existing device row has `devicecheck_pending_ban = true`, use the token for `update_two_bits` with `bit0 = true`, then clear the flag. Otherwise use the token for `query_two_bits`. Treat `bit0 = true` with a `last_update_time` in the current or previous month as banned. If `bit0` is true but older, ignore it (Apple only gives month precision, so iOS bans last roughly 30 to 60 days).
   - Android: decode the Play Integrity token, check package name, request hash, timestamp within 5 minutes, `PLAY_RECOGNIZED` and `MEETS_DEVICE_INTEGRITY`. Compute `hardware_hash = HMAC_SHA256(DEVICE_HASH_PEPPER, androidId)`. Banned if `device_bans` has that hash with `banned_until > now()`.
2. If `INTEGRITY_MODE` is `log`, failed checks are logged and the request continues. If `enforce`, a failed check returns HTTP 403 with `{ error: 'integrity_failed' }`.
3. Upsert the `devices` row by `auth_user_id`: platform, push token, app version, hardware hash, `last_seen_at`. If banned by step 1, set `banned_until` (30 days from now for Android hash bans, end of next month for iOS bit bans).
4. Return `{ deviceId, status, bannedUntil }`.

## create-post (`auth: 'user'`)

Request `CreatePostRequest`, response `CreatePostResponse`. Rejections return HTTP 200 with `{ ok: false, reason }` so the app can show a clear message. Unexpected errors return 500.

Checks run cheapest first:

1. `app_config.posting_enabled` is false: `posting_paused`.
2. Load the device. Missing: 403. Banned: `banned`.
3. `photoPath` must start with `{authUserId}/` and end with `.jpg`: else `bad_photo`.
4. `recent_post_counts`: 3 or more in the last hour, or 10 or more in the last day: `rate_limited`.
5. Location:
   - `capture.mocked` or `submit.mocked`: `mocked_location`.
   - `capture.at` older than 10 minutes or in the future by more than 1 minute: `stale_capture`.
   - `capture.accuracyM > 100`: `low_accuracy`.
   - Distance between capture and submit fixes over 150 m: `location_mismatch`.
6. Attestation for action `create-post` with hash parts `[authUserId, photoPath, capture.at]`. iOS uses `validate_device_token`. Failure under `enforce`: `integrity_failed`.
7. Download the photo with the admin client. Missing or over 3 MB: `bad_photo`.
8. Google Vision `images:annotate` with `SAFE_SEARCH_DETECTION` and `LABEL_DETECTION` (max 10 labels), image sent as base64.
   - Unsafe (rule in section 9): delete the photo, write a `moderation_events` row, call `add_strike`, return `unsafe_image`.
   - No category match: delete the photo, write a `moderation_events` row, return `not_an_item`. No strike.
9. `create_post_row` with the capture point, then write an `allowed` moderation event.
10. Fan out: `alert_targets`, send alerts in batches of 100, insert one `notification_log` row per target with its ticket id or error.
11. Return `{ ok: true, postId, category, notified }`.

The whole function should finish in a few seconds. Fan out stays inline for the pilot. If Berkeley ever has thousands of subscribers in range, move step 10 into `cron-tick`.

## cron-tick (`auth: 'secret'`, `verify_jwt = false`)

Runs every 15 minutes. Each step is independent, so one failing step does not stop the others. Returns a JSON summary of counts.

1. `expire_posts()`.
2. `posts_due_for_nudge()`, send one nudge each, `mark_nudge_sent`, insert `notification_log` rows with `kind = 'nudge'`.
3. Receipts: `notification_log` rows with a `ticket_id`, no `receipt_checked_at`, sent between 15 minutes and 23 hours ago. Fetch receipts in chunks of 300. On `DeviceNotRegistered` set that device's `push_token = null`. Store any error text. Set `receipt_checked_at`.
4. `photos_to_delete()`, remove those objects through the Storage API in chunks of 100, then `mark_photos_deleted`.

# 6. Posting flow (end to end)

1. User taps the camera button. The app asks for camera and location permission if needed.
2. While the camera is open, the app starts a high accuracy location fix.
3. User takes the photo. The app records the capture fix (`lat, lng, accuracyM, mocked, at`). If accuracy is worse than 100 m it waits up to 10 seconds for a better fix, then tells the user to step outside if still poor.
4. Preview screen with "Post it" and "Retake". No caption field in the pilot. Fewer fields means less to moderate.
5. On "Post it": resize to 1,280 px on the long edge, JPEG quality 0.7 (this re-encode also drops EXIF), upload to `post-photos/{authUserId}/{uuid}.jpg`, take a fresh submit fix, get the attestation, call `create-post`.
6. Success: "Posted. 12 people nearby were alerted." Rejection: one plain sentence per reason (section 12).

# 7. Notification flow

**New post alert** (to receivers)

- Title: `Free {category item} nearby`, for example "Free furniture nearby".
- Body: `About {distance} away. Tap to see it.` Distance uses the snapped point and rounds to 0.1 mi.
- `data: { type: 'new_post', postId }`, `channelId: 'alerts'`, `sound: 'default'`, `ttl: 3600` (an alert that arrives after an hour is useless).
- Tap opens `post/[id]`.

**Nudge** (to the poster, once per cycle)

- Title: `Is the {category} still there?`
- Body: `Tap Yes to keep it up, or No to take it down.`
- `data: { type: 'nudge', postId }`, `categoryId: 'still_there'`, `channelId: 'nudges'`.
- Category `still_there` has two actions: `still_there_yes` ("Still there") and `still_there_no` ("Gone"), both with `opensAppToForeground: true`. Opening the app is the simple, reliable route: the response listener calls `respond_nudge` and shows a short confirmation.
- Tapping the notification body opens `post/[id]`, which shows "Still there" and "Gone" buttons when the post is yours.

**What never happens:** the poster is never told their item was taken, and finders are never told who posted.

**Receiver location:** the app calls `update_my_location` whenever it comes to the foreground and when the user opens the feed. No background location. If you have not opened the app in 7 days you stop getting alerts, and Settings says so. This keeps the app out of background location review on both stores. If pilot users say they miss alerts because the location is stale, revisit this after the pilot.

# 8. Lifecycle: nudge, expiry, not here

With default `app_config` values:

| Time since last confirm | What happens |
|---|---|
| 0 h | Post goes live. Alerts sent |
| 24 h | Nudge to poster: "Is it still there?" |
| Poster taps Still there | Clock resets: next nudge in 24 h, expiry in 48 h |
| Poster taps Gone | Post ends now |
| No answer by 48 h | Post expires |
| Any time | Two "Not here" votes from people within 200 m end the post |
| 7 days after creation | Post expires no matter what |
| 3 days after a post ends | Photo deleted from Storage |

For testing, set `nudge_after_minutes = 5` and `expire_after_minutes = 10` in `app_config`. Put them back to 1440 and 2880 before the pilot.

# 9. Moderation

Google Cloud Vision, one `images:annotate` call per photo with `SAFE_SEARCH_DETECTION` and `LABEL_DETECTION`.

**Unsafe rule.** Block when any of these hold:

- `adult` is `LIKELY` or `VERY_LIKELY`
- `violence` is `LIKELY` or `VERY_LIKELY`
- `medical` is `LIKELY` or `VERY_LIKELY` (catches gore)
- `racy` is `VERY_LIKELY`

Unsafe means: photo deleted, `moderation_events` row, one strike, post never created, nobody notified.

**Category rule.** Walk the labels in Vision's order. Keep labels with score at least 0.6. The first label found in this map (case insensitive) sets the category. If none matches, the photo is rejected as `not_an_item` (no strike). That rule also catches spam flyers, screenshots and selfies, because those labels are not in the map.

| Category | Vision labels |
|---|---|
| furniture | Furniture, Couch, Chair, Table, Desk, Shelf, Shelving, Bookcase, Cabinetry, Drawer, Chest of drawers, Bed, Bed frame, Mattress, Futon, Stool, Bench, Nightstand, Dresser, Ottoman |
| electronics | Television, Computer monitor, Laptop, Computer, Electronic device, Speaker, Printer, Gadget, Audio equipment |
| kitchen | Kitchen appliance, Home appliance, Cookware and bakeware, Tableware, Dishware, Microwave oven, Small appliance, Kettle, Mug, Refrigerator |
| books | Book, Publication |
| clothing | Clothing, Shoe, Footwear, Jacket, Bag, Handbag, Luggage and bags, Backpack |
| decor | Lamp, Lighting, Light fixture, Lampshade, Mirror, Picture frame, Rug, Curtain, Vase |
| sports | Bicycle, Bicycle wheel, Sports equipment, Skateboard, Exercise equipment, Ball |
| kids | Toy, Stuffed toy, Baby products, Stroller, Baby carriage, Infant bed |
| plants | Houseplant, Flowerpot |
| other | Box, Cardboard, Basket, Plastic, Container, Storage basket, Household supply |

This map is a starting point. During the pilot, read `moderation_events` where `decision = 'not_an_item'` once a day and add labels that should have matched.

**Reports.** Three reports from different devices hide a post. You review hidden posts in the Supabase table editor and run `admin_confirm_report` (strike) or `admin_restore_post`. Apple asks for timely responses, so plan to check once a day during the pilot.

**Legal note.** If you ever see apparent child sexual abuse material, US law requires a report to NCMEC's CyberTipline and preserving the material, so do not just delete it. Get advice on this before the public launch.

# 10. Device trust and abuse protection

No IP blocking. Campus networks put many people behind one address, so IP bans would hit innocent people.

| Layer | iOS | Android |
|---|---|---|
| Identity per install | Supabase anonymous user | Supabase anonymous user |
| Genuine app and device | DeviceCheck `validate_device_token` on each post | Play Integrity: `PLAY_RECOGNIZED` and `MEETS_DEVICE_INTEGRITY` on register and each post |
| Ban that survives reinstall | DeviceCheck `bit0` on Apple's servers. Month precision, so bans last about 30 to 60 days | HMAC of `ANDROID_ID` in `device_bans`. Survives reinstall, resets on factory reset |
| Live camera only | No gallery picker in the app | Same |
| Location truth | `mocked` flag, accuracy, freshness, capture vs submit distance | Same |
| Rate limits | 3 posts per hour, 10 per day per device | Same, also counted across devices with the same hardware hash |
| Strikes | Unsafe photo or confirmed report. 3 strikes is a 30 day ban | Same |
| Kill switch | `app_config.posting_enabled = false` stops all posting at once | Same |

Notes:

- **DeviceCheck tokens are single use.** Each call that needs one gets a fresh token from the app. `register-device` uses its token for either a query or the pending ban write, never both.
- **`bit1` is unused.** Keep it free for later.
- **`INTEGRITY_MODE`.** Use `log` for local development builds and emulators, where integrity checks cannot pass (Play Integrity needs a Play installed build and DeviceCheck does not run on simulators). Switch to `enforce` once TestFlight and Play internal testing builds pass.
- **Honest limits.** A determined person with a rooted phone and a spoofing setup can still get through for a while. The point is to make abuse slow and costly, and to make the cleanup fast (strikes, reports, the kill switch).
- **Anonymous sign-in limit.** Raise the default 30 sign-ins per hour per IP in the Supabase dashboard before the pilot, because a lecture hall shares one IP.

# 11. Privacy

What is stored and why:

| Data | Where | Why | Kept for |
|---|---|---|---|
| Anonymous user id | Supabase Auth | Per install session | Until the user deletes their data |
| Push token | `devices` | Sending alerts | Until invalid or deleted |
| Last foreground location (one point, overwritten) | `devices.alert_location` | Deciding who gets an alert | Overwritten on each app open |
| Post location (exact) | `posts.location`, server only | Radius matching and "Not here" distance check | With the post row |
| Photo (EXIF removed) | Storage | Showing the item | 3 days after the post ends |
| Keyed hash of ANDROID_ID | `devices`, `device_bans` | Bans that survive reinstall | With the device row, or the ban |
| Vision verdict and labels | `moderation_events` | Tuning and audits | Delete after 90 days (add to cleanup after the pilot) |

Rules:

- No names, emails, phone numbers or contacts. No analytics SDK, no ad SDK, no tracking.
- Clients only ever receive the snapped display point. The exact point never leaves the database.
- The camera screen shows a one-line tip: "Frame the item, not the house." House numbers and faces in a photo are the main leak left.
- Settings has "Delete my data", which calls `delete_my_data` and signs out.
- App Store privacy label: precise location, photos, device ID, not linked to identity, not used for tracking. Play Data safety form: the same, with deletion available in app.
- The privacy policy (written by the release workstream) says all of the above in plain words and gives a contact email.

# 12. Mobile app

Expo SDK 58, Expo Router, TypeScript. Development builds with `expo-dev-client`, because the integrity package, notifications and the local module need native code and will not run in Expo Go.

Packages: `expo-router`, `expo-dev-client`, `expo-constants`, `@supabase/supabase-js`, `@react-native-async-storage/async-storage`, `expo-camera`, `expo-location`, `expo-notifications`, `expo-device`, `expo-application`, `expo-crypto`, `expo-file-system`, `expo-image-manipulator`, `expo-image`, `@expo/app-integrity`, `base64-arraybuffer`. Install all with `npx expo install` so versions match SDK 58.

Screens:

| Route | Owner | What it does |
|---|---|---|
| `app/_layout.tsx` | WS5a | Creates the anonymous session, registers the device, sets up notification categories, channels and listeners, refreshes location on foreground, routes to `welcome` or `banned` when needed |
| `app/welcome.tsx` | WS5a | Shown once. Three community rules (only free stuff, no people or house numbers, no junk or hazards), contact email, then asks for location and notification permission |
| `app/settings.tsx` | WS5a | Radius picker (0.25, 0.5, 0.75, 1 mi), category toggles, alerts on or off, "Delete my data", contact email, privacy policy link, stale location notice |
| `app/banned.tsx` | WS5a | Plain message with the end date and contact email |
| `app/index.tsx` | WS5b | Feed of nearby posts: photo, category, distance, time ago. Pull to refresh. Big camera button. Empty state: "Nothing nearby right now." |
| `app/post/new.tsx` | WS5b | Camera, preview, post. Shows rejection messages |
| `app/post/[id].tsx` | WS5b | Photo, category, distance, "Open in Maps", "Not here", "Report". If yours: "Still there" and "Gone" |

Rejection messages (exact copy):

| Reason | Message |
|---|---|
| posting_paused | Posting is paused right now. Try again later. |
| banned | This device can't post right now. |
| rate_limited | You've posted a lot recently. Try again in a bit. |
| stale_capture | That photo is too old. Take a new one. |
| low_accuracy | We couldn't pin your location. Step outside and try again. |
| location_mismatch | You moved too far from where you took the photo. Take a new one here. |
| mocked_location | Turn off location spoofing to post. |
| integrity_failed | This device couldn't be verified. |
| bad_photo | Something went wrong with the photo. Take a new one. |
| unsafe_image | That photo isn't allowed. |
| not_an_item | We couldn't see an item in that photo. Try again with the item in frame. |

Design: plain and fast. One accent color that is not blue (suggest a warm terracotta, `#B4532A`), system fonts, large tap targets. No onboarding carousel.

# 13. Configuration and secrets

Edge Function secrets (`supabase secrets set`):

| Name | Used by | Notes |
|---|---|---|
| `INTEGRITY_MODE` | register-device, create-post | `log` or `enforce` |
| `DEVICE_HASH_PEPPER` | register-device, create-post | Long random string. Never change it after launch or Android bans reset |
| `APPLE_TEAM_ID` | DeviceCheck | From Apple Developer account |
| `APPLE_DEVICECHECK_KEY_ID` | DeviceCheck | Key created with DeviceCheck enabled |
| `APPLE_DEVICECHECK_PRIVATE_KEY` | DeviceCheck | Contents of the .p8 file |
| `APPLE_DEVICECHECK_ENV` | DeviceCheck | `development` or `production` |
| `ANDROID_PACKAGE_NAME` | Play Integrity | For example `app.curb.berkeley` |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Play Integrity | Service account linked to the Play Console app |
| `GOOGLE_VISION_API_KEY` | Vision | API key restricted to the Vision API |

App environment (`mobile/.env`, public values only):

| Name | Notes |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key, never the secret key |
| `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER` | For Play Integrity standard requests |
| `EXPO_PUBLIC_CONTACT_EMAIL` | Shown in welcome, settings and banned screens |
| `EXPO_PUBLIC_PRIVACY_URL` | Hosted privacy policy |

The EAS project id lives in `app.json` under `extra.eas.projectId` and is passed to `getExpoPushTokenAsync`.

# 14. Testing plan

**Database (pgTAP, `supabase test db`), owned by WS1**

- `authenticated` cannot select, insert, update or delete any table directly.
- `nearby_posts` returns snapped coordinates, respects both radii, hides ended posts and posts the caller marked "Not here".
- `alert_targets` respects both radii, categories, stale location, ban, notifications off and the hourly cap, and never includes the poster.
- `respond_nudge` timing math and poster-only rule.
- `mark_not_here`: 200 m rule, one vote each, ends the post at 2.
- `report_post` hides at 3. `add_strike` bans at 3 and writes `device_bans`.
- `expire_posts` and the 7 day cap.

**Edge Function helpers (`deno test`), owned by the workstream that writes each helper**

- Location checks (fresh, accurate, not mocked, capture vs submit under 150 m).
- Vision unsafe rule and label to category mapping, using saved sample Vision responses.
- Request hash input, DeviceCheck JWT header and claims, Play Integrity verdict check with sample payloads.

**Mobile**

- `npx tsc` with no errors and `npx expo lint` clean. No UI test framework for the pilot.

**Two phone field test** (your Android plus one friend's iPhone), run before inviting anyone:

1. Fresh install on both, welcome screen, permissions granted.
2. Phone A posts a real item. Phone B at about 300 m gets the alert within 10 seconds.
3. Phone B sets radius to 0.25 mi and walks about 700 m away. A new post from A does not alert B.
4. Phone B turns off furniture. A furniture post does not alert B. A kitchen post does.
5. Photo of a poster or a screen is rejected as `not_an_item`.
6. With `nudge_after_minutes = 5`, A gets the nudge. Yes keeps it. Next nudge, No ends it. A is never told when B taps "Not here".
7. B and a third device tap "Not here" within 200 m. The post disappears.
8. Three reports hide a post. `admin_restore_post` brings it back.
9. Turn on a mock location app on Android: posting fails with `mocked_location`.
10. Reinstall the app on a device you have banned in the SQL editor: it stays banned (Android hash; iOS bit once the pending write has happened).
11. Delete my data, reopen: fresh device, old posts gone.

# 15. Release plan

| Phase | What | Exit when |
|---|---|---|
| 0. Local | Supabase local stack (needs Docker) or a free dev project. EAS development builds on your Android and one iPhone. `INTEGRITY_MODE = log` | Field test steps 1 to 9 pass |
| 1. Private pilot | Join the Apple Developer Program and create the Google Play Console account. TestFlight internal testers and Play internal testing track. Production Supabase project. `INTEGRITY_MODE = enforce` once both platforms pass | Two weeks with no crash reports, alerts arriving on time, nudges correct, and you have tuned the label map |
| 2. Store prep | Host the privacy policy. App Store privacy label and Play Data safety form. Content rating. Review notes explaining no accounts, moderation, reporting and blocking. If your Play account is a personal one created after November 13, 2023, run the closed test with at least 12 testers for 14 continuous days | Closed test done, listings ready |
| 3. Submit | Submit to both stores. Keep posting scoped to Berkeley by checking the capture point is inside a Berkeley bounding box in `create-post` (one extra check, added only at this phase if you want it) | Approved |

App Review notes should say: no accounts by design; every photo is screened before anyone sees it; users can report any post; abusive devices are banned; contact email is in the app.

# 16. Sub agent workstreams

## Order

```
WS0 Foundation and contracts        (alone, first)
        |
        +--> WS1 Database
        +--> WS2 Device trust
        +--> WS3 Post pipeline
        +--> WS4 Push and cron
        +--> WS5a App shell and settings
        +--> WS5b Camera, feed and post screens
        +--> WS6 Release kit
        |
WS7 Integration and fix pass         (alone, last)
```

WS1 to WS6 can all run at the same time because WS0 writes every shared file and every cross-workstream function as a typed stub first. Each later workstream fills in only its own files.

## Who owns what

| Workstream | Owns (creates or edits) | Uses but never edits |
|---|---|---|
| WS0 | `shared/contracts.ts`, `scripts/sync-contracts.sh`, repo scaffold, `mobile/app.json`, `mobile/package.json`, `mobile/src/lib/supabase.ts`, `mobile/src/lib/api.ts`, `mobile/src/lib/location.ts`, `supabase/config.toml`, stubs for every file listed below | none |
| WS1 | `supabase/migrations/*`, `supabase/seed.sql`, `supabase/tests/*` | contracts |
| WS2 | `supabase/functions/_shared/googleAuth.ts`, `_shared/deviceCheck.ts`, `_shared/playIntegrity.ts`, `_shared/attestation.ts`, `supabase/functions/register-device/*`, `mobile/modules/device-check/*`, `mobile/src/lib/deviceTrust.ts` | contracts, WS1 SQL names |
| WS3 | `_shared/vision.ts`, `_shared/categories.ts`, `_shared/locationChecks.ts`, `supabase/functions/create-post/*` | contracts, `attestation.ts`, `push.ts` |
| WS4 | `_shared/push.ts`, `supabase/functions/cron-tick/*` | contracts |
| WS5a | `mobile/app/_layout.tsx`, `welcome.tsx`, `settings.tsx`, `banned.tsx`, `mobile/src/lib/notifications.ts`, `mobile/src/ui/theme.ts` | contracts, `api.ts`, `location.ts`, `deviceTrust.ts` |
| WS5b | `mobile/app/index.tsx`, `mobile/app/post/new.tsx`, `mobile/app/post/[id].tsx`, `mobile/src/lib/photo.ts`, `mobile/src/ui/PostCard.tsx` | contracts, `api.ts`, `location.ts`, `deviceTrust.ts`, `theme.ts` |
| WS6 | `docs/privacy-policy.md`, `docs/store-listing.md`, `docs/release-checklist.md`, `docs/field-test.md`, `mobile/eas.json` | everything else, read only |
| WS7 | Any file, but only to fix mismatches and failing checks | none |

## Stub signatures WS0 writes

Mobile:

```ts
// mobile/src/lib/deviceTrust.ts
export async function prepareDeviceTrust(): Promise<void>
export async function getAttestation(
  action: 'register' | 'create-post', parts: string[]
): Promise<DeviceAttestation>

// mobile/src/lib/notifications.ts
export async function getPushToken(): Promise<string | null>
export async function setupNotificationHandling(): Promise<void>

// mobile/src/lib/photo.ts
export async function preparePhoto(uri: string): Promise<string>

// mobile/src/ui/theme.ts
export const theme: { accent: string; text: string; muted: string; bg: string; card: string; danger: string; radius: number; pad: number }
```

Edge Functions:

```ts
// supabase/functions/_shared/attestation.ts
export async function verifyAttestation(input: {
  action: 'register' | 'create-post'
  parts: string[]
  attestation: DeviceAttestation
  device: { devicecheck_pending_ban: boolean } | null
}): Promise<AttestationResult>

// supabase/functions/_shared/push.ts
export async function sendPush(messages: PushMessage[]): Promise<PushTicketResult[]>
export async function fetchReceipts(ticketIds: string[]): Promise<Record<string, PushReceipt>>

// supabase/functions/_shared/vision.ts
export async function analyzePhoto(jpegBytes: Uint8Array): Promise<VisionResult>

// supabase/functions/_shared/categories.ts
export function categoryFromLabels(labels: VisionLabel[]): Category | null

// supabase/functions/_shared/locationChecks.ts
export function checkLocation(
  capture: GeoFix, submit: GeoFix, now: Date
): CreatePostRejectReason | null
```

The types `AttestationResult`, `PushMessage`, `PushTicketResult`, `PushReceipt`, `VisionResult`, `VisionLabel` are defined in contracts (Appendix A).

# Appendix A. shared/contracts.ts

WS0 writes this file exactly. After that, only WS7 may change it, and every change is followed by `scripts/sync-contracts.sh`.

```ts
export type Platform = 'ios' | 'android'

export const CATEGORIES = [
  'furniture', 'electronics', 'kitchen', 'books', 'clothing',
  'decor', 'sports', 'kids', 'plants', 'other',
] as const
export type Category = (typeof CATEGORIES)[number]

export const CATEGORY_NOUN: Record<Category, string> = {
  furniture: 'furniture', electronics: 'electronics', kitchen: 'kitchen stuff',
  books: 'books', clothing: 'clothes', decor: 'decor', sports: 'sports gear',
  kids: 'kids stuff', plants: 'plants', other: 'stuff',
}

export type PostStatus = 'live' | 'gone' | 'expired' | 'hidden'
export type ReportReason = 'unsafe' | 'not_free' | 'spam' | 'other'

export const LIMITS = {
  radiusOptionsM: [400, 800, 1200, 1600],
  defaultRadiusM: 1200,
  maxRadiusM: 1600,
  postsPerHour: 3,
  postsPerDay: 10,
  alertsPerDevicePerHour: 6,
  notHereThreshold: 2,
  notHereMaxDistanceM: 200,
  reportsToHide: 3,
  strikesToBan: 3,
  banDays: 30,
  captureMaxAgeSec: 600,
  captureFutureSkewSec: 60,
  captureMaxAccuracyM: 100,
  captureToSubmitMaxM: 150,
  alertLocationStaleDays: 7,
  photoMaxBytes: 3_000_000,
  photoMaxEdgePx: 1280,
  photoJpegQuality: 0.7,
  integrityMaxAgeSec: 300,
  visionMinLabelScore: 0.6,
} as const

export const STORAGE_BUCKET = 'post-photos'
export const photoPathFor = (authUserId: string, id: string) => `${authUserId}/${id}.jpg`

export type GeoFix = {
  lat: number
  lng: number
  accuracyM: number
  mocked: boolean
  at: string
}

export type DeviceAttestation =
  | { platform: 'ios'; deviceCheckToken: string }
  | { platform: 'android'; integrityToken: string; androidId: string }

export type AttestAction = 'register' | 'create-post'
export const requestHashInput = (action: AttestAction, parts: string[]) =>
  [action, ...parts].join('|')

export type AttestationResult = {
  ok: boolean
  platform: Platform
  reason: string | null
  hardwareHash: string | null
  iosBanned: boolean
  iosBanWritten: boolean
}

export type RegisterDeviceRequest = {
  platform: Platform
  pushToken: string | null
  appVersion: string
  attestation: DeviceAttestation
}
export type RegisterDeviceResponse = {
  deviceId: string
  status: 'ok' | 'banned'
  bannedUntil: string | null
}

export type CreatePostRequest = {
  photoPath: string
  capture: GeoFix
  submit: GeoFix
  attestation: DeviceAttestation
}
export type CreatePostRejectReason =
  | 'posting_paused' | 'banned' | 'rate_limited' | 'stale_capture'
  | 'low_accuracy' | 'location_mismatch' | 'mocked_location'
  | 'integrity_failed' | 'bad_photo' | 'unsafe_image' | 'not_an_item'
export type CreatePostResponse =
  | { ok: true; postId: string; category: Category; notified: number }
  | { ok: false; reason: CreatePostRejectReason }

export type NearbyPost = {
  id: string
  category: Category
  photo_path: string
  display_lat: number
  display_lng: number
  distance_m: number
  created_at: string
  is_mine: boolean
}

export type MyDevice = {
  device_id: string
  status: 'ok' | 'banned'
  banned_until: string | null
  notify_enabled: boolean
  radius_m: number
  categories: Category[]
  strikes: number
}

export type NudgeResult = 'kept' | 'ended' | 'not_yours' | 'not_live'
export type NotHereResult =
  | 'counted' | 'removed' | 'too_far' | 'already_voted' | 'own_post' | 'not_live'
export type ReportResult = 'reported' | 'hidden' | 'already_reported'

export const RPC = {
  myDevice: 'my_device',
  updateMySettings: 'update_my_settings',
  updateMyLocation: 'update_my_location',
  nearbyPosts: 'nearby_posts',
  respondNudge: 'respond_nudge',
  markNotHere: 'mark_not_here',
  reportPost: 'report_post',
  deleteMyData: 'delete_my_data',
} as const

export type RpcArgs = {
  my_device: Record<string, never>
  update_my_settings: { p_radius_m: number; p_categories: Category[]; p_notify_enabled: boolean }
  update_my_location: { p_lat: number; p_lng: number }
  nearby_posts: { p_lat: number; p_lng: number }
  respond_nudge: { p_post_id: string; p_still_there: boolean }
  mark_not_here: { p_post_id: string; p_lat: number; p_lng: number }
  report_post: { p_post_id: string; p_reason: ReportReason }
  delete_my_data: Record<string, never>
}

export const INTERNAL_RPC = {
  recentPostCounts: 'recent_post_counts',
  createPostRow: 'create_post_row',
  alertTargets: 'alert_targets',
  addStrike: 'add_strike',
  postsDueForNudge: 'posts_due_for_nudge',
  markNudgeSent: 'mark_nudge_sent',
  expirePosts: 'expire_posts',
  photosToDelete: 'photos_to_delete',
  markPhotosDeleted: 'mark_photos_deleted',
} as const

export type InternalRpcArgs = {
  recent_post_counts: { p_device_id: string; p_hardware_hash: string | null }
  create_post_row: {
    p_device_id: string; p_photo_path: string; p_category: Category
    p_labels: string[]; p_lat: number; p_lng: number
  }
  alert_targets: { p_post_id: string }
  add_strike: { p_device_id: string; p_reason: string }
  posts_due_for_nudge: Record<string, never>
  mark_nudge_sent: { p_post_id: string }
  expire_posts: Record<string, never>
  photos_to_delete: Record<string, never>
  mark_photos_deleted: { p_paths: string[] }
}

export const FUNCTIONS = {
  registerDevice: 'register-device',
  createPost: 'create-post',
  cronTick: 'cron-tick',
} as const

export type PushData =
  | { type: 'new_post'; postId: string }
  | { type: 'nudge'; postId: string }

export const NUDGE_CATEGORY_ID = 'still_there'
export const NUDGE_ACTIONS = { yes: 'still_there_yes', no: 'still_there_no' } as const
export const ANDROID_CHANNELS = { alerts: 'alerts', nudges: 'nudges' } as const

export type PushMessage = {
  to: string
  title: string
  body: string
  data: PushData
  channelId: string
  categoryId?: string
  sound?: 'default'
  ttl?: number
}
export type PushTicketResult =
  | { status: 'ok'; id: string }
  | { status: 'error'; message: string; error: string | null }
export type PushReceipt =
  | { status: 'ok' }
  | { status: 'error'; message: string; error: string | null }

export type VisionLikelihood =
  | 'UNKNOWN' | 'VERY_UNLIKELY' | 'UNLIKELY' | 'POSSIBLE' | 'LIKELY' | 'VERY_LIKELY'
export type VisionLabel = { description: string; score: number }
export type VisionResult = {
  safeSearch: {
    adult: VisionLikelihood; violence: VisionLikelihood
    racy: VisionLikelihood; medical: VisionLikelihood; spoof: VisionLikelihood
  }
  labels: VisionLabel[]
  unsafe: boolean
}
```

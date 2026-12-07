# Integration report (WS7)

Run on December 6, 2026 against the local Supabase stack (CLI 2.90.0, Docker), Deno 2.9.8 and Node 24 on Windows. `docs/SPEC.md` is the reference throughout.

## What I fixed

| File | Change |
|---|---|
| `supabase/config.toml` | `enable_anonymous_sign_ins = true`. The app signs in anonymously, so the local stack refused every app session. Stack restarted to pick it up. |
| `supabase/functions/_shared/vision.ts` | Optional `GOOGLE_VISION_API_URL` override for the annotate endpoint. Empty or unset means the real Google endpoint. Test seam only. |
| `supabase/functions/_shared/push.ts` | Optional `EXPO_PUSH_API_URL` override for the Expo push base (`/send` and `/getReceipts` are appended). Empty or unset means `https://exp.host/--/api/v2/push`. Test seam only. |
| `supabase/functions/.env.example` | The two override names, empty, under a "local testing only" comment. |

No contract, migration, mobile or spec change was needed. No "not implemented" stub is left anywhere in `mobile/` or `supabase/functions/`.

One side effect: `push.ts` now reads an env var, so the push tests need `--allow-env` like the device trust and post tests already do. `deno test tests/push_chunking.test.ts` without flags now fails 7 of 8; with `--allow-env` all pass.

## Checks and results

All commands run in this session; results are what I saw.

| Check | Command | Result |
|---|---|---|
| Contracts sync | `bash scripts/sync-contracts.sh`, then compare each copy minus its header line with `shared/contracts.ts` | Both copies identical; nothing changed in git |
| Database reset | `supabase db reset` | 6 migrations and the seed applied, exit 0 |
| Database tests | `supabase test db` | 10 files, 234 tests, `Result: PASS` (run before and after the integration run) |
| Type check | `deno check` on all 23 tracked `.ts` files under `supabase/functions` | exit 0 |
| Lint | `deno lint` on the same 23 files | `Checked 23 files`, no findings |
| Unit tests | `deno test --allow-env --allow-read tests/` in `supabase/functions` | 74 passed, 0 failed (42 device trust, 24 post, 8 push), counted after the Vision fix below |
| Mobile types | `npx tsc --noEmit` in `mobile/` | exit 0, no output |
| Mobile lint | `npx expo lint` in `mobile/` | exit 0, no output |
| End to end | scripted run, see below | 35 of 35 checks passed |

## Cross checks

- Every `RPC` and `INTERNAL_RPC` name in `shared/contracts.ts` exists in the migrations with the same argument names and types (checked against `pg_proc` in the running database). Client RPCs are executable by `authenticated` only; internal ones by `service_role` only; `anon` can execute none.
- Every column the three Edge Functions read or write exists in `0001_extensions_and_tables.sql`.
- Every wrapper in `mobile/src/lib/api.ts` maps to a real RPC, function or Storage call, and the app touches Supabase only through `api.ts` (plus auth state and sign out).
- Return shapes, confirmed against the real functions: `recent_post_counts` comes back as an array of one row, which `create-post` handles. `photos_to_delete` returns rows of `{ photo_path }`, so `cron-tick` uses its object branch; the plain string branch is never hit but is harmless. `expire_posts` returns a bare integer. `alert_targets` and `posts_due_for_nudge` columns match the types in the functions.
- Attestation hash parts match on both sides: `register` uses `[authUserId]`, `create-post` uses `[authUserId, photoPath, capture.at]`.
- Error names: a failed RPC reaches the app as `Error(message)` with the SQL name as the message. Seen for real: `device_not_registered` before registering, `banned` from a write RPC on a banned device. Edge Function rejections that matter to users (`banned`, `mocked_location` and the rest) come back as HTTP 200 `{ ok: false, reason }` and map to the SPEC section 12 copy. Non-2xx Edge Function replies (400, 401, 403, 500) lose their body in `api.ts` `invoke()`: supabase-js 2.120 reports only "Edge Function returned a non-2xx status code". No screen branches on those today; see decision 11.

## End to end run (step 6)

Nothing called Apple, Google or Expo, and no push was sent.

- A local stub HTTP server stood in for Vision (it answered with `supabase/functions/tests/fixtures/vision_couch.json`) and for Expo `/send` and `/getReceipts` (it gave ok tickets, and a `DeviceNotRegistered` receipt for seed device 2). The functions reached it through the two new env overrides.
- `supabase functions serve` could not be used: see "Needs action outside the repo", item A. Instead a scratch Deno harness loaded the three unmodified `index.ts` files in one process, with the env the hosted platform provides (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`) plus `INTEGRITY_MODE=log`, dummy Android secrets and the stub URLs, and routed `/functions/v1/<name>` to them. Every other path went to the local gateway, so auth, PostgREST and Storage were the real local services. The driver used the app's own supabase-js build with the publishable key.

What was proven:

1. Anonymous sign in works (`is_anonymous: true`).
2. `register-device` (Android, empty integrity token, so the check fails and log mode continues) returns `{ deviceId, status: 'ok', bannedUntil: null }` and writes the `devices` row with platform, push token, app version and a hardware hash.
3. Upload of a real JPEG to `post-photos/{authUserId}/{uuid}.jpg` with the same call shape as `uploadPhoto` succeeds.
4. `create-post` with a mocked submit fix returns HTTP 200 `{ ok: false, reason: 'mocked_location' }`.
5. `create-post` happy path returns `{ ok: true, category: 'furniture', notified: 3 }`. Vision was called once with both features and `maxResults: 10`. `posts` has a live row at the capture point with 1 day to the nudge and 2 days to expiry. `moderation_events` has one `allowed` row. `notification_log` has three `alert` rows with ticket ids, one per target (seed devices 1, 2 and 3; device 4 in West Berkeley and the poster were not alerted). Alert payloads had the SPEC section 7 title, body, `data`, `channelId: 'alerts'`, `ttl: 3600` and `sound: 'default'`.
6. `nearby_posts` as the poster returns the post with `is_mine: true` and the snapped point (37.865, -122.259); a signed URL for the live photo works.
7. With the device banned by hand: `update_my_location` raises `banned`, `create-post` returns `{ ok: false, reason: 'banned' }`, `register-device` returns `status: 'banned'`.
8. `create-post` from a signed in user with no device row returns 403 `{ error: 'device_not_found' }`.
9. `cron-tick` called with the local secret key in `apikey` (after backdating the alert log rows 20 minutes, making the post's nudge due, expiring one seed post and backdating one orphan upload 25 hours, all on the local database) returned `{ expired: 1, nudged: 1, receiptsChecked: 3, tokensCleared: 1, photosDeleted: 1, errors: [] }`. Checked in the database: the seed post is `expired`; the poster got one nudge with `categoryId: 'still_there'` and `channelId: 'nudges'`; `nudge_sent_at` is set and a `nudge` log row exists; all three alert rows have `receipt_checked_at`; seed device 2 lost its push token and its row stores `DeviceNotRegistered`; the orphan object is gone from Storage.
10. `cron-tick` with no key, or with the publishable key, returns 401.
11. The `curb-cron-tick` job exists on `*/15 * * * *`. Its own command text, run with throwaway local Vault secrets, reached `cron-tick` through `pg_net` and got 200 with no step errors.

Afterwards the test photos were removed through the Storage API, `supabase db reset` restored the seed (no Vault secrets, 4 users, 0 objects) and `supabase test db` passed again. The stack is left running.

To repeat it: set the two override URLs to a stub server reachable from wherever the functions run (`host.docker.internal` works from Docker on this machine), and serve the functions with a CLI that provides the new key env vars.

## Needs action outside the repo

A. **Local function serving needs a newer Supabase CLI.** CLI 2.90.0 gives the edge runtime `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_JWKS`, but not `SUPABASE_PUBLISHABLE_KEYS` or `SUPABASE_SECRET_KEYS`, and it skips any `SUPABASE_` name in `--env-file`. `@supabase/server` 1.10.0 reads only the new key names, so under `supabase start` or `supabase functions serve` all three functions answer 500 `MISSING_DEFAULT_PUBLISHABLE_KEY` before any repo code runs. The CLI's current source injects both variables, and v3.5.0 is out. I did not upgrade it (outside the repo). After upgrading, rerun step 6 through `supabase functions serve`.
B. **The hosted project must use the new API keys and JWT signing keys.** `withSupabase({ auth: 'user' })` rejects legacy HS256 user tokens (no `kid`) and legacy `eyJ...` API keys. The local stack already issues tokens with a `kid`. `docs/release-checklist.md` does not mention this; verify it when creating the project.
C. **EAS project id** in `mobile/app.json` is still empty, so `getPushToken` returns null and no device gets alerts until it is set (already in the release checklist).
D. **Still needs a device or credentials:** the Swift DeviceCheck module (never compiled), real DeviceCheck and Play Integrity, the Vision `?key=` auth form, Expo delivery, and whether supabase-js needs `react-native-url-polyfill` on device (WS0 left it out because new dependencies were not allowed).

## Decisions for Phoenix

These change behavior, so I left them as built.

1. **Receipt chunk size.** `push.ts` fetches receipts in chunks of 1000 (Expo's documented limit). SPEC sections 2 and 5 say 300. Pick one and align the other.
2. **Location probing.** `nearby_posts` and `mark_not_here` test a client-chosen point against the exact post location, so a script can narrow down the exact spot. Options: test against the snapped point, rate limit these RPCs, or accept for the pilot.
3. **`admin_restore_post`** revives any hidden post, including one hidden because its poster was banned, and ignores `expires_at` until the next `expire_posts` run.
4. **Banned iPhone escape.** `delete_my_data` deletes the row carrying `devicecheck_pending_ban`, so a banned iPhone user who deletes their data before the next `register-device` call comes back unbanned.
5. **Hidden posts' photos** are never deleted (kept for review and the CSAM note), but the privacy policy says photos go 3 days after the post ends.
6. **Android ban date** is reset to now plus 30 days on every launch of a hash-banned device, so it can outlive the `device_bans` row.
7. **Notification permission** is requested by `getPushToken` at startup, before the welcome screen. A user who grants it later has no push token registered until the next launch.
8. **Photo cleanup after Delete my data** can take up to 24 hours (`photos_to_delete` only takes unreferenced objects older than 24 hours); the spec says "the next cron-tick".
9. **`moderation_events` retention.** The privacy policy promises 90 days; no cleanup exists (SPEC 11 says add it after the pilot).
10. **`androidId` is client supplied.** In `log` mode a modified client can send another device's `androidId` and borrow its hash. `enforce` mode returns 403 first.
11. **Registration failures look like network errors.** Under `enforce`, a failed register attestation is a 403, and because `invoke()` drops non-2xx bodies the app says "Couldn't start Curb. Check your connection." Showing "This device couldn't be verified." would need `invoke()` to read the error body.
12. **Unset `INTEGRITY_MODE`** makes `register-device` return 500 but makes `create-post` behave as `enforce`. Both fail closed; say which one you want.

## Added after the pass (orchestrator)

- `supabase/functions/_shared/vision.ts`: a network-level failure of the Vision call now throws a fixed `vision_network_error`. The runtime error text can include the request URL, which carries the API key, so it must not reach the logs. `create-post` still fails closed with a 500. Covered by a new test in `supabase/functions/tests/post_vision.test.ts`.
  - Checked after the change: `deno check` and `deno lint` clean on 23 files, `deno test --allow-env --allow-read tests/` 74 passed. The end to end flow passed again (21 of 21). With the Vision stub stopped, `create-post` returned 500, no post row was written, and the function log showed only `Error: vision_network_error` with its stack; the key did not appear anywhere in the log.
  - The key stays in `?key=`. Google's general API key guide shows the `X-goog-api-key` header for REST calls, but the Vision docs only show `?key=` (or OAuth bearer tokens), and I could not confirm the header for `images:annotate` without a live call. Revisit once a real key exists.
  - The body read (`res.json()`) is still outside the catch. A probe on Deno 2.9.8 found that neither a refused connection nor a connection dropped mid-body ("error reading a body from connection") put the key in the error text. The catch still matters for runtimes whose fetch errors include the URL. The edge runtime's older Deno was not probed.

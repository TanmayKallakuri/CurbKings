# NOTES-WS1

Files: `supabase/migrations/0001` to `0006`, `supabase/seed.sql`, `supabase/tests/01` to `10`. No contract names changed.

## Checks run (local stack, Supabase CLI 2.90.0, postgres image 17.6.1.106, PostGIS 3.3.7)

- `supabase db reset`: all six migrations and the seed apply clean.
- `supabase test db`: 10 files, 234 tests, `Result: PASS` (after the review fixes below).
- Mutation checks: with the hourly alert cap, the Not here threshold and the distance rounding each broken by hand in the live DB, the suite failed on exactly those tests (7 failures). After the review fixes, re-granting TRUNCATE to authenticated and removing the `mark_nudge_sent` guard failed 3 tests. Both times it passed again after `db reset`.
- `supabase db lint --local -s public,private --level warning`: no schema errors.
- Through the real APIs (PostgREST, Storage, GoTrue admin) with two throwaway users, since deleted: client RPC errors arrive as `{"code":"P0001","message":"device_not_registered"}` etc.; anon calling a client RPC and a user calling an internal function both get 42501; the secret key can call internal functions and read tables; a direct table read by a user gets 42501 (after the grant revoke); `my_device`, `nearby_posts`, `update_my_settings` and `delete_my_data` still work for a user. Storage: upload to own folder 200; other folder, PNG, over 3 MB and re-upload of the same path all 400; another user can read a photo only while its post is live (signed URL works too); a user token cannot delete; the secret key can.
- The cron command, run by hand in a rolled back transaction with throwaway Vault secrets, queues `POST {project_url}/functions/v1/cron-tick` with the `apikey` header.

## Deviations and decisions

Review fixes (code-sanity-checker, PASS with medium findings, fixed at the orchestrator's request):

- `0001` revokes all table and sequence privileges in `public` from `anon` and `authenticated` (Supabase grants them by default, TRUNCATE included). RLS stays on with no policies. `service_role` keeps its grants because the Edge Functions use tables directly. Default privileges are unchanged, so a table added later gets the grants back unless its migration revokes them.
- `mark_nudge_sent` only stamps a post that is still live and due (`status = 'live' and nudge_due_at <= now()`), so a Still there tap that lands while `cron-tick` is sending does not get overwritten and the next nudge still happens.
- `admin_confirm_report` locks the poster's device row before the post, the same order `add_strike` uses, so the two cannot deadlock.
- The cron call passes `timeout_milliseconds := 30000` (documented `net.http_post` argument; the documented default is 2000 ms).
- Tests: the expire cap check no longer sits on the `<=` edge; `photos_to_delete` and storage checks only look at the test's own paths; storage update and delete are tried against a photo the caller can read; the feed order check no longer matches insert order; the caller's own hidden post is checked.

- `pg_net` is created `with schema extensions` (Supabase pg_net docs) instead of the spec's bare `create extension if not exists pg_net`. Locally it already exists there.
- Added one private helper, `private.make_point(p_lat, p_lng)`, used by every function that takes coordinates. It raises `invalid_location` for null or out of range values instead of storing a null point.
- Error names added beyond `invalid_radius`, `invalid_categories`, `invalid_reason`, `device_not_registered`, `banned`: `invalid_location`, `invalid_notify_enabled` (null flag), `invalid_answer` (null `p_still_there`, so a null cannot end a post), `post_not_found` (`report_post` and `admin_confirm_report` on a missing id), `invalid_category` and `device_not_found` (`create_post_row`), `device_not_found` (`add_strike`). All raise as SQLSTATE P0001 with the name as the message.
- `respond_nudge` and `mark_not_here` return `not_live` for an unknown post id.
- `update_my_location` is a write RPC, so it raises `banned` for a banned device. WS5a should check `my_device` before calling it on foreground.
- `alert_targets` also skips devices that already have an `alert` row for this post, so a retry cannot hit the `notification_log_one_alert` unique index. It orders by distance before the limit of 500.
- Radius checks are written as two `ST_DWithin` calls (post radius and device radius) instead of one at `least(...)`. Same result; it lets `alert_targets` use the `devices` GIST index (checked with EXPLAIN).
- `add_strike` bans when strikes reach 3 or more and the device is not currently banned. A strike on a banned device only counts. After a ban ends, the next strike bans again. `devicecheck_pending_ban` is set only for iOS. `device_bans` keeps the later `banned_until` on conflict.
- `report_post` hides only live posts at 3 reports and returns `hidden` whenever the post ends up hidden. A device may report its own post.
- `admin_confirm_report` hides the post only if it is live (gone or expired posts stay ended) and returns `add_strike`'s result. `admin_restore_post` acts only on hidden posts.
- Hidden posts never count as ended: `expire_posts` skips them and `photos_to_delete` keeps their photos, so a reviewer can still see the photo (and see the CSAM note in SPEC section 9).
- Bucket limit is 3,000,000 bytes to match `LIMITS.photoMaxBytes`, not 3 MiB.
- Seed auth users are placeholder `auth.users` rows (no credentials) as in the Supabase CLI workflow docs, with `is_anonymous = true` and empty token strings. Nobody can sign in as them. Device 4 sits in West Berkeley toward the Marina, about 2 km from Shattuck and Center.

## Decisions for Phoenix

Reviewer findings left as the spec defines them. Each needs a product call.

1. Location probing. `nearby_posts` and `mark_not_here` test a client-chosen point against the exact post location (SPEC 4). A script that calls them from many made-up points can narrow down the exact spot (for example by watching where the post drops out of `nearby_posts`, or where `mark_not_here` flips between `too_far` and `counted`), which weakens the "exact point never leaves the server" promise in SPEC 11. Options: test radius and the 200 m rule against the snapped point instead, rate limit these RPCs per device, or accept it for the pilot.
2. `admin_restore_post` brings back any hidden post, including one hidden because its poster was banned, while the poster is still banned. It also ignores `expires_at`, so a restored post past its expiry stays live until the next `expire_posts` run (at most 15 minutes).
3. `delete_my_data` deletes the device row that carries `devicecheck_pending_ban`. A banned iPhone user who deletes their data before the next `register-device` call can come back unbanned, because the DeviceCheck bit was never written to Apple. Options: write the bit before deleting (needs an Edge Function), keep a pending-ban row keyed by something that survives, or accept it.
4. `photos_to_delete` only covers `gone` and `expired` posts. Photos of hidden posts are kept with no end date (useful for review and the CSAM preservation note in SPEC 9), which conflicts with the "3 days after the post ends" line in the SPEC 11 retention table. Options: delete a hidden post's photo some days after it was hidden, or update the privacy table.

## For WS7

- `supabase/config.toml` has `enable_anonymous_sign_ins = false`. The app signs in anonymously, so local testing needs it set to `true` (WS0's file, not touched here).
- Spec conflict, not resolved here: `delete_my_data` says photos go at the next `cron-tick`, but `photos_to_delete` only picks up unreferenced objects older than 24 hours. After a delete, a fresh photo can stay up to 24 hours. I implemented the `photos_to_delete` definition as written.
- To let local pg_cron reach the local function, create the two Vault secrets by hand with a URL the db container can reach (for example `http://host.docker.internal:54321` or `http://kong:8000`) and the local secret key. Not done here.
- Local image bug: in a psql session as `postgres`, `set role authenticated` followed by calling a function that role cannot execute crashes the Postgres backend (signal 11, the stack recovers in seconds). The same call through PostgREST returns a normal 42501. The tests therefore check function grants with `has_function_privilege` instead of calling denied functions.
- Supabase grants new `public` functions to anon and authenticated by default. Any function added later must revoke them by hand, as these migrations do.
- `supabase start` created an empty `supabase/snippets/` folder (Studio). It is not WS1's; ignore or gitignore it.
- The local stack is left running.

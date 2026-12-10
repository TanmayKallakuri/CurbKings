# Release checklist

Source: SPEC section 15 and section 13. Tick each box yourself. Nothing here has been done for you. Items marked "verify" were not checked against current docs. Menu names in the Apple, Google and Supabase dashboards change, so read what is on screen.

## Phase 0. Local

- [ ] Docker running, local Supabase stack up (`supabase start`), or a free dev project.
- [ ] `supabase db reset` and `supabase test db` pass.
- [ ] `INTEGRITY_MODE` is `log` in the local function secrets.
- [ ] EAS development builds installed on your Android phone and one iPhone (profile `development` in `mobile/eas.json`).
- [ ] Field test steps 1 to 9 pass (see `docs/field-test.md`).

## Accounts and enrollment (Phase 1 start)

- [ ] Enroll in the Apple Developer Program. Fee: check current fee. Needed for TestFlight, DeviceCheck and store submission.
- [ ] Create the Google Play Console developer account. Fee: check current fee. Note whether it is a personal or organization account and the creation date (this decides the closed test rule below).
- [ ] Create an Expo account and the EAS project, then put the project id in `mobile/app.json` under `extra.eas.projectId`.
- [ ] Confirm the bundle id and package are final: `app.curb.berkeley` on both stores. They cannot change after the first upload.

## Apple setup

- [ ] Create an App ID for `app.curb.berkeley` and an App Store Connect app record.
- [ ] Create a DeviceCheck key in the Apple Developer account (Keys, enable DeviceCheck). Download the `.p8` file once. It cannot be downloaded again. Store it safely, never in git.
- [ ] Note the Team ID and the key id.
- [ ] Decide `APPLE_DEVICECHECK_ENV`: `development` for local debug builds, `production` for TestFlight and store builds (SPEC says this is unverified for TestFlight, so test it).
- [ ] Add push credentials through EAS when it asks (APNs key). Verify in the current EAS push docs.

## Google setup

- [ ] Create a Google Cloud project. Write down its project number (used as `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER`).
- [ ] Enable the Play Integrity API in that project.
- [ ] Enable the Cloud Vision API in that project. Billing must be on for Vision. The first 1,000 units per feature per month are free (SPEC section 2). Set a budget alert.
- [ ] Create a service account for Play Integrity decoding. Download its JSON key. Never commit it.
- [ ] In Play Console, link the Cloud project to the app (App integrity) and give the service account access. Verify the exact steps and role in the current Play Integrity docs.
- [ ] Create an API key for Vision and restrict it to the Cloud Vision API only. Restrict by API (application restrictions do not work well from Edge Functions, verify).
- [ ] Set up Firebase Cloud Messaging credentials in EAS so Android push works. Verify in the current EAS push docs.
- [ ] Verify the Play Integrity decode call and response field name before relying on them (SPEC section 2).

## Supabase production project

- [ ] Create a production Supabase project.
- [ ] Link the repo and push migrations (`supabase link`, `supabase db push`).
- [ ] Confirm PostGIS, pg_cron and pg_net are enabled.
- [ ] Authentication, Sign In Methods: turn on anonymous sign-ins.
- [ ] Raise the anonymous sign-in rate limit per IP above the default of 30 per hour (Authentication, Rate Limits). A lecture hall shares one IP.
- [ ] Confirm the `post-photos` bucket is private with a 3 MB limit and `image/jpeg` only.
- [ ] Create the two Vault secrets once, in the SQL editor, not in a migration:
  - `project_url` is `https://YOUR-REF.supabase.co`
  - `secret_key` is the project secret key
- [ ] Confirm the cron schedule exists and `cron-tick` runs every 15 minutes (check `cron.job` and the function logs).
- [ ] Deploy the three functions: `register-device`, `create-post`, `cron-tick`. `cron-tick` must have `verify_jwt = false`.

## Edge Function secrets (SPEC section 13)

Set with `supabase secrets set`. Never paste real values into this file.

- [ ] `INTEGRITY_MODE` (start with `log`)
- [ ] `DEVICE_HASH_PEPPER` (long random string, never change it after launch or Android bans reset)
- [ ] `APPLE_TEAM_ID`
- [ ] `APPLE_DEVICECHECK_KEY_ID`
- [ ] `APPLE_DEVICECHECK_PRIVATE_KEY` (contents of the `.p8` file)
- [ ] `APPLE_DEVICECHECK_ENV`
- [ ] `ANDROID_PACKAGE_NAME` (`app.curb.berkeley`)
- [ ] `GOOGLE_SERVICE_ACCOUNT_JSON`
- [ ] `GOOGLE_VISION_API_KEY`

## App environment (`mobile/.env`, public values only)

- [ ] `EXPO_PUBLIC_SUPABASE_URL`
- [ ] `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (publishable key, never the secret key)
- [ ] `EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER`
- [ ] `EXPO_PUBLIC_CONTACT_EMAIL`
- [ ] `EXPO_PUBLIC_PRIVACY_URL`
- [ ] For EAS builds, make sure these values reach the build (EAS environment variables for the profile). Verify in current EAS docs, because `.env` is local only.

## Private pilot builds

- [ ] Build iOS: profile `production` or `preview` as needed, then upload to TestFlight. Add internal testers.
- [ ] Build Android: profile `preview` (APK) for quick installs, `production` (app bundle) for the Play internal testing track. Upload the first bundle in Play Console by hand if the API refuses (verify).
- [ ] Add internal testers on Play internal testing.
- [ ] Both platforms pass a real post with `INTEGRITY_MODE = log`, and the function logs show the integrity checks passing.
- [ ] Switch `INTEGRITY_MODE` to `enforce` and redeploy or reset the secret. Repeat a post and a register on both platforms.
- [ ] Reset `app_config` timings to defaults (SPEC section 8): `nudge_after_minutes = 1440`, `expire_after_minutes = 2880`. Also confirm `max_lifetime_minutes = 10080`, `photo_retention_minutes = 4320`, `posting_enabled = true`.
- [ ] Exit when: two weeks with no crash reports, alerts arrive on time, nudges are correct, and you have tuned the label map (read `moderation_events` where `decision = 'not_an_item'` once a day).
- [ ] Add the 90 day cleanup of `moderation_events` that the privacy policy promises (SPEC section 11 says add it after the pilot). The policy states 90 days, so do this before public launch.

## Store prep (Phase 2)

- [ ] Host the privacy policy (`docs/privacy-policy.md`) at a public URL. Fill in {CONTACT_EMAIL} and the effective date first. Put the URL in `EXPO_PUBLIC_PRIVACY_URL` and in both store listings.
- [ ] Fill in the App Store privacy label from `docs/store-listing.md`.
- [ ] Fill in the Play Data safety form from `docs/store-listing.md`.
- [ ] Answer the content rating questionnaires on both stores.
- [ ] Paste the listing text and review notes from `docs/store-listing.md`. Check character limits.
- [ ] Screenshots and icon for both stores.
- [ ] Confirm the app shows the contact email (welcome, settings, banned) and has Report on every post (App Store guideline 1.2).
- [ ] Decide about the legal note in SPEC section 9 (reporting apparent child sexual abuse material to NCMEC). Get advice before the public launch.
- [ ] Plan to check hidden posts once a day (Supabase table editor, then `admin_confirm_report` or `admin_restore_post`). A restore only works for 7 days after the post was hidden. After that `admin_restore_post` fails with `restore_window_passed`, or with `photo_deleted` once the photo is gone, and the post stays hidden.

## Google Play closed test rule

- [ ] If your Play account is a personal account created after November 13, 2023, run a closed test with at least 12 testers opted in for 14 continuous days before you can apply for production access. Verify the current numbers on the Play Console help page before you start.
- [ ] Recruit testers early, because the 14 days only count while 12 or more stay opted in.
- [ ] Organization accounts may not need this. Verify.

## Submit (Phase 3)

- [ ] Optional: add a Berkeley bounding box check on the capture point in `create-post` (SPEC section 15, only if you want it).
- [ ] Submit the iOS build for App Review with the review notes.
- [ ] Submit the Android release for production review.
- [ ] Keep the kill switch ready: `update public.app_config set posting_enabled = false;`
- [ ] Exit when both stores approve.

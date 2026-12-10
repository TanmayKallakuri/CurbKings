# Where we left off

Last updated 2026-12-09. This is the pick-up point for the owner setup. Everything here uses free services only.

## Done

1. **Photo screening key.** A Gemini API key is stored as the `GEMINI_API_KEY` function secret on the hosted Supabase project. Real posts work end to end: item photos go live, a photo with no item is rejected. The key was shared in a chat, so replace it with a fresh one under the same secret name when convenient.
2. **Contact email.** Stored as the GitHub Actions secret `CONTACT_EMAIL`, so it is built into the APK without appearing in the repo. The privacy policy still has the `{CONTACT_EMAIL}` placeholder; fill it once there is a dedicated address.
3. **Expo project.** Created and linked through `extra.eas.projectId` in `mobile/app.json`.
4. **Backend fixes, live on the hosted project.**
   - Moderation records are deleted after 90 days.
   - Photos of hidden posts are deleted 7 days after hiding; a restore is refused after that.
   - The functions return error codes, and the app shows why a post failed.
5. **APK v0.1.1.** Tagged; the build runs in GitHub Actions and publishes to Releases. Check that it finished.

## Next: step 4, Firebase project (owner)

Android push alerts go through Firebase. Free, no card.

**Part A: the app file**
1. At console.firebase.google.com, create a project named "Curb". Turn Google Analytics off.
2. Add an Android app with the package name `app.curb.berkeley`, then register it.
3. Download `google-services.json` and move it into the `mobile/` folder. It is git-ignored.

**Part B: let Expo send**
1. In Firebase: Project settings, Service accounts, Generate new private key. This file is a secret; keep it out of the repo and out of chats.
2. At expo.dev: open the curb project, Credentials, Android. Add `app.curb.berkeley` if asked, then upload the file under FCM V1 service account key.

**After that (developer)**
- Store the contents of `mobile/google-services.json` as the GitHub Actions secret `GOOGLE_SERVICES_JSON`. The build already reads it: the workflow writes the file into `mobile/`, and `mobile/app.config.js` points `android.googleServicesFile` at it whenever the file exists. Without the secret the build still succeeds, with push alerts off.
- Tag a new APK and test a real push alert between two phones.

## Then: step 5, host the web app for iPhone

Needs the owner's OK to deploy the web build to Vercel's free tier. After that: web push, so iPhone users get alerts once the site is on their Home Screen.

## Decisions still open

- **Web clients are trusted without a device check**, so bans on web users do not stick. Proposed: accept for the pilot.
- **Gemini free tier lets Google use posted photos to improve its products.** Proposed: add one sentence to the privacy policy (wording in `NOTES-WS9.md`).
- **Location probing.** A script could find a post's exact spot by querying from many points. Proposed: measure from the 100 m grid point.
- **Hidden photos and review.** The 7-day deletion replaces the earlier choice to keep hidden photos for review. Confirm no longer retention is needed.

## Smaller follow-ups

- Real app icons in place of the Expo placeholder.
- Raise the anonymous sign-in rate limit before a pilot.
- Replace the placeholder attestation secrets before setting `INTEGRITY_MODE=enforce`.
- Mention the new `admin_restore_post` errors in the release checklist.
- The first post after a deploy took about 13 seconds against about 4 normally; check whether that repeats.
- Not yet tested for real: removal of a hidden post's photo from storage, push alerts, an iPhone browser.

## Skipped because they cost money

- Google Play Console (Play Store listing and real Android integrity checks).
- Apple Developer Program (native iPhone app). The web app covers iPhone.

# Where we left off

Last updated 2026-12-11. This is the pick-up point for the owner setup. Everything here uses free services only.

## Done

1. **Photo screening key.** A Gemini API key is stored as the `GEMINI_API_KEY` function secret on the hosted Supabase project. Real posts work end to end: item photos go live, a photo with no item is rejected. The key was shared in a chat, so replace it with a fresh one under the same secret name when convenient.
2. **Contact email.** Stored as the GitHub Actions secret `CONTACT_EMAIL`, so it is built into the APK without appearing in the repo. The privacy policy still has the `{CONTACT_EMAIL}` placeholder; fill it once there is a dedicated address.
3. **Expo project.** Created and linked through `extra.eas.projectId` in `mobile/app.json`.
4. **Backend fixes, live on the hosted project.**
   - Moderation records are deleted after 90 days.
   - Photos of hidden posts are deleted 7 days after hiding; a restore is refused after that.
   - The functions return error codes, and the app shows why a post failed.
5. **APK v0.1.1.** Tagged; the build runs in GitHub Actions and publishes to Releases. Check that it finished.

## Next: test a real alert (owner)

Firebase was dropped because the console asked for payment. Alerts now go through Web Push in the web app, for Android and iPhone alike. Details in `NOTES-WS10.md`.

The web app is live at https://curb-gray.vercel.app.

1. **Android:** open the link in Chrome, go to Settings, turn on alerts and allow notifications. Optional: Chrome menu, Add to Home screen.
2. **iPhone:** open the link in Safari, tap Share, Add to Home Screen, open Curb from the Home Screen, then turn on alerts in Settings.
3. From a second device nearby, post an item. The first device should get "Free ... nearby", and tapping it should open the post.

Not yet tested on a real device: delivery, the iPhone permission prompt, and tap-to-open.

## Parked: Android push in the native APK

Needs a Firebase project (`google-services.json` as the GitHub Actions secret `GOOGLE_SERVICES_JSON`, plus an FCM V1 key uploaded at expo.dev). The build already reads the secret when it exists. Until then the APK has no alerts.

## Decisions still open

- **Contact email on the web app.** `EXPO_PUBLIC_CONTACT_EMAIL` is not set on Vercel, so the web app shows no contact address. Needs the owner's OK to add it there.
- **Web clients are trusted without a device check**, so bans on web users do not stick. Proposed: accept for the pilot.
- **Gemini free tier lets Google use posted photos to improve its products.** Proposed: add one sentence to the privacy policy (wording in `NOTES-WS9.md`).
- **Location probing.** A script could find a post's exact spot by querying from many points. Proposed: measure from the 100 m grid point.
- **Hidden photos and review.** The 7-day deletion replaces the earlier choice to keep hidden photos for review. Confirm no longer retention is needed.

## Smaller follow-ups

- Real app icons in place of the Expo placeholder.
- Raise the anonymous sign-in rate limit before a pilot.
- Replace the placeholder attestation secrets before setting `INTEGRITY_MODE=enforce`.
- The first post after a deploy took about 13 seconds against about 4 normally; check whether that repeats.
- Not yet tested for real: removal of a hidden post's photo from storage, push alerts, an iPhone browser.
- Mention the web app link and alerts in the README.

## Skipped because they cost money

- Google Play Console (Play Store listing and real Android integrity checks).
- Apple Developer Program (native iPhone app). The web app covers iPhone.

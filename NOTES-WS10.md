# NOTES-WS10 (web push and hosting)

The web app is hosted and can receive alerts. This replaces Firebase as the alert path for Android: Android users who want alerts use the web app, installed to the Home Screen. The native APK still works for everything else.

Web app: https://curb-gray.vercel.app (Vercel free tier, project `curb`, deployed from `mobile/` with `vercel deploy --prod`).

## How it works

- **Subscription.** In Settings, the alerts switch asks for notification permission, subscribes the browser with the VAPID public key, and sends the subscription to `register-device` as `pushToken`. The text is `{"endpoint": ..., "keys": {"p256dh": ..., "auth": ...}}`.
- **Storage.** The subscription sits in `devices.push_token`, where phones keep their Expo token. No migration. A token that starts with `{` is a browser subscription.
- **Sending.** `_shared/push.ts` `sendPush` splits messages by token kind. Browser ones go to `_shared/webPush.ts`, which signs a VAPID token (RFC 8292), encrypts the payload with `aes128gcm` (RFC 8291) using WebCrypto, and posts to the subscription's endpoint. Phones go through Expo as before.
- **Receiving.** `mobile/public/sw.js` shows the notification and opens `/post/<id>` on tap.
- **Gone subscriptions.** Web Push has no receipts. A 404 or 410 from the push service clears the device's token at send time, and only if the stored token is still the one that was refused.

## Files

- Server: `supabase/functions/_shared/webPush.ts` (new), `_shared/push.ts`, `register-device/index.ts`, `create-post/index.ts`, `cron-tick/index.ts`, `tests/webPush.test.ts` (new), `shared/contracts.ts` (`PushTicketResult` ok id may be null).
- App: `mobile/public/sw.js` (new), `mobile/src/lib/notifications.ts`, `mobile/src/lib/registration.ts` (new, holds the register-device call that used to be in `_layout.tsx`), `mobile/app/_layout.tsx`, `mobile/app/settings.tsx`, `mobile/app/welcome.tsx`.
- Hosting: `mobile/vercel.json` (build command, SPA rewrite, `sw.js` served uncached).

## Configuration

- Function secrets on the hosted project: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. The private key exists only there. To rotate, generate a new P-256 pair, set all three, and rebuild the web app with the new public key; browsers resubscribe on their next launch.
- Vercel production variables: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_VAPID_PUBLIC_KEY`, `EXPO_PUBLIC_PRIVACY_URL`. `EXPO_PUBLIC_CONTACT_EMAIL` is not set, so the web app shows no contact email yet.

## Decisions and limits

1. **Allowed push services.** `register-device` accepts only endpoints on `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com` and `*.notify.windows.com`, over https with no port or credentials, and the sender refuses redirects. The endpoint comes from the client and the server posts to it, so this is what stops a client from pointing the server somewhere else. A browser with another push service is refused with `bad_request`.
2. **Retry rules.** A network error, a timeout, a 429, a 5xx or missing VAPID secrets count as temporary, so a nudge is tried again on the next tick. Any other refusal counts as final. A 401 or 403 (for example after a key rotation, before the browser has resubscribed) is final for that message and does not clear the token.
3. **No action buttons.** iPhone shows none, so the web nudge says "Open your post to say if it is still there." and opens the post.
4. **iPhone needs the Home Screen app.** Safari exposes push only to an installed web app (iOS 16.4 and later). In a plain Safari tab, Settings explains how to add Curb to the Home Screen.
5. **Turning alerts off** unsubscribes the browser and registers a null token. **Delete my data** does the same and leaves alerts off for the fresh device until the user opts in again.
6. **Startup.** Reading the subscription at launch is limited to 4 seconds. If it takes longer, the app registers with the last token it knew and corrects it in the background.
7. **Tap on an alert** focuses an open Curb window and navigates it. If the browser refuses the navigation (a window the service worker does not control yet), the window is focused but stays on its current page.
8. **Fan-out size.** Browser sends run 20 at a time with a 5 second limit each. Several hundred slow sends in one post could approach the function time limit; fine for a pilot.

## Checks run

- `deno check`, `deno lint`, and `deno test --allow-env --allow-read tests/` in `supabase/functions`: all pass. The encryption is checked against the worked example in RFC 8291, and a signed request is decrypted with an independent receiver in the test.
- `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform web` in `mobile`: all pass.
- Hosted: the three functions are deployed; `register-device` answers 400 for a subscription on an unknown host. The site serves the app, `sw.js` (uncached), the manifest and a post deep link.

Not verified: a real alert delivered to Chrome on Android or to an iPhone Home Screen app, the permission prompt on iPhone, and the tap-to-open behaviour on a real device.

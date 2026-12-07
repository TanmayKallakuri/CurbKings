# NOTES-WS5a

Files: `mobile/app/_layout.tsx`, `welcome.tsx`, `settings.tsx`, `banned.tsx`, `mobile/src/lib/notifications.ts`, `mobile/src/ui/theme.ts` (added `onAccent`, `border`, `tapMin`; nothing renamed).

## Deviations and decisions

- Docs check (expo-notifications SDK 58): `shouldShowBanner` and `shouldShowList` replace the old `shouldShowAlert`. The cold-start response comes from the synchronous `getLastNotificationResponse()` followed by `clearLastNotificationResponse()`; the `...Async` variants are deprecated.
- Cold-start and listener dedupe: the layout handles the launch response once, then subscribes. A ref skips the first listener event if it matches the launch response, in case the native side re-delivers it.
- Navigation: the Stack is not rendered until registration finishes. The redirect to `/banned` or `/welcome` runs once `useRootNavigationState().key` exists and the Stack has mounted.
- Failure screen: if startup fails (offline, attestation error), the layout shows a message and a "Try again" button instead of spinning forever. Not in the spec; needed so the app is not stuck.
- "Delete my data" order is `deleteMyData`, `AsyncStorage.clear()`, then `supabase.auth.signOut({ scope: 'local' })`, not sign out first. The layout listens for `SIGNED_OUT` and re-runs startup (new anonymous user, register, welcome). Clearing before sign out avoids the new session or the welcome flag being wiped by a late clear. This also means any `SIGNED_OUT` (for example a rejected refresh token) restarts startup.
- `getPushToken` returns null when `extra.eas.projectId` is empty (it is `""` in app.json today) or the token request throws, rather than crashing registration. Push will not work until the EAS project id is set.
- Notification permission is requested by `getPushToken` during startup, so on first launch the system prompt appears before the welcome screen. The welcome screen's own `requestPermissionsAsync` is then a no-op. A user who denies at that point, or grants later, has no push token registered until the next launch; fixing that needs a re-register after welcome, which was outside the files owned here.
- Banned status is read once at startup. `banned.tsx` fetches `myDevice()` only for the end date.
- Radius labels are computed from `LIMITS.radiusOptionsM` (400 m to "0.25 mi", 800 to "0.5 mi", 1200 to "0.75 mi", 1600 to "1 mi").
- Category toggles allow turning all categories off (no alerts then). Settings saves immediately on each change and reverts with an Alert on failure.
- `typedRoutes` is on, but `.expo/types` is not generated here, so `router.push('/post/<id>')` type-checks as a plain string. Re-check after Metro generates route types.

## Checks run (from mobile/)

- `npx eslint app/_layout.tsx app/welcome.tsx app/settings.tsx app/banned.tsx src/lib/notifications.ts src/ui/theme.ts`: exit 0, no problems.
- `npx tsc --noEmit` (whole project): exit 0.
- `npx expo lint` (full) not run; only my files were linted.
- No sanity-checker subagent was run; I reviewed the code by hand.

## Needs a real development build on a device

- Push token, permission prompts, Android channels, nudge action buttons, foreground banners.
- Cold-start launch from a notification tap and from a nudge action (and that it is handled once).
- Play Integrity / DeviceCheck registration (depends on deviceTrust.ts from another workstream) and the banned redirect.
- Delete flow end to end (needs the backend `delete_my_data`), including the restart into welcome.
- Location refresh on foreground.

# NOTES-WS2 (device trust)

## Files

- `supabase/functions/_shared/googleAuth.ts`, `deviceCheck.ts`, `playIntegrity.ts`, `attestation.ts` (stub replaced, signature unchanged)
- `supabase/functions/register-device/index.ts`, `register-device/bans.ts` (new: ban date helpers, kept out of `index.ts` so tests can import them without starting `Deno.serve`)
- `supabase/functions/tests/deviceTrust_hash.test.ts`, `deviceTrust_appleJwt.test.ts`, `deviceTrust_verdict.test.ts`, `deviceTrust_iosMonth.test.ts`, `deviceTrust_verify.test.ts`
- `mobile/modules/device-check/` (`expo-module.config.json`, `index.ts`, `src/CurbDeviceCheckModule.ts`, `ios/CurbDeviceCheck.podspec`, `ios/CurbDeviceCheckModule.swift`)
- `mobile/src/lib/deviceTrust.ts` (stub replaced, signatures unchanged)

No contract change needed.

## Docs checked, and what the spec left unverified

- Play Integrity decode, confirmed from Google's API discovery document (revision 20261203): `POST https://playintegrity.googleapis.com/v1/{packageName}:decodeIntegrityToken`, body `{ integrityToken }`, scope `https://www.googleapis.com/auth/playintegrity`, response `{ tokenPayloadExternal }`. `requestDetails` has `requestPackageName`, `requestHash`, `nonce`, `timestampMillis` (int64, serialized as a string). `appRecognitionVerdict` is one of `UNKNOWN`, `PLAY_RECOGNIZED`, `UNRECOGNIZED_VERSION`, `UNEVALUATED`. `deviceRecognitionVerdict` is an array of `UNKNOWN`, `MEETS_BASIC_INTEGRITY`, `MEETS_DEVICE_INTEGRITY`, `MEETS_STRONG_INTEGRITY`, `MEETS_VIRTUAL_INTEGRITY`. This matches the spec. Note: Android Studio emulators with Play get `MEETS_VIRTUAL_INTEGRITY`, which fails our check, as intended. The REST reference page for decodeIntegrityToken returned 404 to a fetch helper, which is why I used the discovery document (`https://playintegrity.googleapis.com/$discovery/rest?version=v1`). It is machine-readable and authoritative for the wrapper field and the scope. The guide page (developer.android.com/google/play/integrity/standard) shows the body as `{ "integrity_token": ... }`, the proto field name. The discovery document gives the JSON name `integrityToken`, and Google's proto3 JSON parsing accepts both, so the code sends `integrityToken`. The verdicts page shows `timestampMillis` as a quoted string. The guide says `requestHash` is at most 500 bytes and is echoed verbatim. A SHA-256 hex digest is 64.
- Apple DeviceCheck, from Apple's doc pages: base URLs as in the spec. The paths are `/v1/validate_device_token`, `/v1/query_two_bits` and `/v1/update_two_bits`. The body has `device_token`, `transaction_id` and `timestamp` (ms), and `bit0`/`bit1` are optional on update, so we send only `bit0`. `last_update_time` is `YYYY-MM`. The JWT follows the APNs provider token rules: ES256, header `kid`, claims `iss` (team id) and `iat`. The "no bits yet" reply is documented only as "200 Bit State Not Found", with no body format, so the parser treats any 200 body that is not JSON with `bit0` as not found.
- `withSupabase({ auth: 'user' })` and anonymous sessions: I read the `@supabase/server` 1.10.0 source (the version Deno resolved for `npm:@supabase/server@1`). User mode requires a string `sub` and sets `userClaims.id = sub`. It has no `is_anonymous` filter, so anonymous users should pass. I confirmed this by reading the code only, not against a running stack.
- Expo local modules (SDK 58): I checked the layout against `create-expo-module` 58.0.3 and `expo-module-template` 58.0.9 (downloaded to scratch, not into the repo). Autolinking scans `./modules` by default (`expo-modules-autolinking` 58.1.0 in node_modules), and a module folder without a `package.json` is accepted.
- `@expo/app-integrity` 58.0.2, `expo-application` and `expo-crypto`: I read their installed type declarations and the Android native source. `requestIntegrityCheckAsync` resolves to the token string, and `digestStringAsync` defaults to hex.

## Deviations and decisions

1. **Native module name is `CurbDeviceCheck`, not `DeviceCheck`.** A pod named `DeviceCheck` would build a Swift module with the same name as Apple's `DeviceCheck` framework, which `import DeviceCheck` would then hit. The folder is still `mobile/modules/device-check`. The pod is `CurbDeviceCheck`, the Swift class is `CurbDeviceCheckModule`, and the JS module name is `CurbDeviceCheck`.
2. **iOS-only native code.** `expo-module.config.json` lists only `apple`. The JS wrapper uses `requireOptionalNativeModule`, so importing it on Android does not crash. On Android, `isSupported()` throws and `generateToken()` rejects, as required, without a Kotlin stub.
3. **No `package.json` or `app.json` change is needed.** Autolinking picks up `modules/device-check` by default. DeviceCheck needs no entitlement and no Info.plist key. The module links at `expo prebuild` / `pod install` on a Mac or in an EAS build.
4. **What throws and what fails.** `verifyAttestation` throws only when a secret it needs is missing. It checks per platform up front: iOS needs `APPLE_TEAM_ID`, `APPLE_DEVICECHECK_KEY_ID` and `APPLE_DEVICECHECK_PRIVATE_KEY`; Android needs `DEVICE_HASH_PEPPER`, `ANDROID_PACKAGE_NAME` and `GOOGLE_SERVICE_ACCOUNT_JSON`. Everything else returns `ok: false` with a reason: Apple or Google HTTP errors, network errors, and a secret that is present but malformed (`devicecheck_error: ...`, `play_integrity_error: ...`). This way `log` mode keeps working through an Apple or Google outage, and `enforce` mode turns those into 403.
5. **Empty tokens (simulator, emulator).** These return `ok: false` with `missing_devicecheck_token` or `missing_integrity_token`, and nothing is sent to Apple or Google. On iOS with a pending ban and an empty token, nothing is written and `devicecheck_pending_ban` stays set for the next launch.
6. **Android hardware hash.** It is computed whenever `androidId` is non-empty, even when the integrity verdict fails, so the `device_bans` lookup still works in `log` mode. `register-device` writes `hardware_hash` only when it is non-null, so an empty `androidId` never wipes a stored hash. Known limit, left as is: `androidId` comes from the client, and Play Integrity does not attest it. In `log` mode the hash is used even when the verdict failed, so a modified client could send another device's `androidId`. In `enforce` mode a failed verdict returns 403 before anything is stored.
7. **Ban dates (decision for Phoenix).** Each launch of a hash-banned Android device sets `devices.banned_until` to now plus 30 days. That date can therefore outlive the `device_bans` row by up to 30 days after the last launch. This follows the spec literally ("30 days from now for Android hash bans") and was left unchanged. The alternative is to copy `device_bans.banned_until` onto the device row instead.
   **Ban date details.** An Android hash ban sets `now + LIMITS.banDays`. An iOS bit ban sets the last millisecond of next month (UTC). Neither ever shortens a later `banned_until` already on the row, so a longer ban set by hand in the SQL editor survives a relaunch. The response carries `bannedUntil` only while the device is banned, and `null` otherwise.
8. **Play Integrity freshness.** The rule is `|now - timestampMillis| <= LIMITS.integrityMaxAgeSec`, so a token dated more than 5 minutes in the future also fails.
9. **`INTEGRITY_MODE`.** Any value other than `log` or `enforce` is treated as a configuration error: `register-device` returns 500 `{ error: 'internal_error' }` and logs the cause.
10. **`register-device` input.** A malformed body, or `platform` not matching `attestation.platform`, gets 400 `{ error: 'bad_request' }`. Strings are capped: tokens at 16 KB, `pushToken` at 256, `appVersion` at 64, `androidId` at 128. Database and configuration errors get 500 `{ error: 'internal_error' }`. A missing user id gets 401.
11. **Client provider lifecycle.** `prepareIntegrityTokenProviderAsync` runs once per launch, as a memoized promise. If preparing or a token request fails, the memo is cleared so the next `getAttestation` prepares again. This follows Google's guidance for an invalid provider and is not a retry loop. The client lowercases the hex digest explicitly, to match the server.
12. **Apple JWT is made per request** (`iat` now) and not cached, as specified. The APNs page that Apple's DeviceCheck docs point to says APNs rejects new tokens issued more than once every 20 minutes. The DeviceCheck docs say nothing like that. If DeviceCheck ever returns auth errors from token churn, cache the JWT for about 50 minutes.
13. **Key formats.** `APPLE_DEVICECHECK_PRIVATE_KEY` also accepts a PEM stored with literal `\n` escapes. The Google key comes from `private_key` in the service account JSON.
14. **Google token response.** If the response has no `access_token` string, it throws, which becomes a `play_integrity_error` reason. If `expires_in` is missing or not a positive number, the token is cached for 3600 s.
15. **Logging.** No token, key or androidId is logged. Errors carry the HTTP status. Apple errors also carry the first 120 characters of Apple's reply body, whose documented replies are fixed descriptive strings. A parse failure on `GOOGLE_SERVICE_ACCOUNT_JSON` is rethrown with a fixed message, because V8's `JSON.parse` error includes a snippet of the input, which could hold key material.

## Checks run (Windows, Git Bash)

From `supabase/functions` with Deno 2.9.8:
- `deno check _shared/googleAuth.ts _shared/deviceCheck.ts _shared/playIntegrity.ts _shared/attestation.ts register-device/index.ts register-device/bans.ts tests/deviceTrust_*.test.ts`: exit 0.
- `deno lint` on the same files: "Checked 11 files", no findings.
- `deno test --allow-env tests/deviceTrust_*.test.ts`: 42 passed, 0 failed. The tests use stubbed `fetch` and generated throwaway keys, and make no network calls.

From `mobile`:
- `npx tsc --noEmit -p .`: exit 0 for the whole project at the time of the run. `--listFiles` confirms my three TS files were included.
- `npx eslint src/lib/deviceTrust.ts modules/device-check/index.ts modules/device-check/src/CurbDeviceCheckModule.ts`: exit 0.

## Not done: needs a Mac, real devices or credentials

- **The Swift module has not been compiled.** There is no Mac here. It was written against the Expo Modules API and Apple's DCDevice API (`generateToken()` async, `isSupported`).
- Real DeviceCheck calls (validate, query, update two bits) need an Apple Developer key and a real iPhone. DeviceCheck does not run on simulators.
- Real Play Integrity needs a Play-installed build, a Google Cloud project number, and a service account linked in Play Console.
- `register-device` was type-checked but has not run against a Supabase stack: Docker and the stack belong to another agent. The upsert assumes the WS1 `devices` and `device_bans` columns from SPEC section 4.
- I have not checked whether TestFlight builds use DeviceCheck's production endpoint (the spec lists this as unverified). Set `APPLE_DEVICECHECK_ENV` per build type when you test.

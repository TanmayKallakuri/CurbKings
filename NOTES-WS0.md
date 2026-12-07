# NOTES-WS0

Expo SDK: 58.1.1 (default template, `sdkVersion` 58.0.0). No version mismatch.

## Deviations and decisions

- Template routes: create-expo-app put screens in `mobile/src/app`. Moved to `mobile/app/` as the spec's layout says; deleted the template's `src/app`, components, constants, hooks, global.css, reset-project script, extra images, `mobile/README.md`, `mobile/LICENSE`, and the template's `.claude/` and `.vscode/` (the latter set `sortMembers` on save). Kept `mobile/AGENTS.md` (Expo's own guidance for agents).
- Import alias: `@/*` maps to `mobile/src/*` (template tsconfig). Mobile files import contracts as `@/contracts`.
- app.json: name `Curb`, slug/scheme `curb`, userInterfaceStyle `light`, splash and adaptive icon background `#FAF7F2`, `ios.supportsTablet` false, web block removed. Plugins added by hand: expo-dev-client, expo-camera, expo-location, expo-notifications (expo install only added expo-image).
- Camera plugin: `microphonePermission: false` and `recordAudioAndroid: false` (app takes photos only, no audio permission needed).
- Location plugin: only `locationWhenInUsePermission` set (spec text). `locationAlwaysPermission` and `locationAlwaysAndWhenInUsePermission` set to `false` so no Always strings or background location are declared (spec: no background location).
- Verified with `expo prebuild --platform android` (output deleted): manifest has CAMERA, ACCESS_FINE/COARSE_LOCATION, no RECORD_AUDIO, no background location. iOS prebuild cannot run on Windows, so the iOS Info.plist keys were not inspected.
- expo-notifications: plain plugin, no icon or channel config (channels are WS5a code). Android push needs FCM credentials via EAS later; not done here.
- `@expo/app-integrity`, `expo-image-manipulator`, `expo-device`, `expo-crypto`, `expo-application` have no config plugin.
- package.json scripts: `expo prebuild` rewrote `android`/`ios` to `expo run:android` / `expo run:ios`; removed `reset-project` and `web`. `lint` script left as is but eslint is not installed, so `expo lint` was not run.
- supabase-js on React Native: docs examples import `react-native-url-polyfill/auto`. Not added, since the prompt allows no extra libraries. If WS7 sees URL errors on device, add it then. `supabase.ts` also wires `AppState` to start/stop auto refresh, per the current Supabase RN guidance.
- expo-file-system SDK 58 uses the new `File` class; `uploadPhoto` uses `new File(uri).base64()` rather than legacy `readAsStringAsync`.
- `invoke` helper in api.ts takes `Record<string, unknown>` bodies (the contract request types are plain type aliases and satisfy it).
- Stubs in `supabase/functions/_shared/` are non-async functions that throw, with `_`-prefixed params, because Deno lint's `require-await` rejects `async` functions that only throw. Callers still `await` them fine. Implementers may switch to `async` once they add awaits.
- Edge Function placeholders return `Response.json({ error: 'not_implemented' }, { status: 501 })` wrapped in `Promise.resolve`, because `withSupabase` handlers must return `Promise<Response>`.
- `supabase/config.toml` function entries use `[functions.<name>]` with `enabled = true` and `verify_jwt`.
- `.gitattributes` forces LF on `*.sh`. Root `.gitignore` covers node_modules, .expo, .env (but not `.env.example`), mobile/ios, mobile/android, supabase/.temp, supabase/.branches, supabase/functions/.env.
- mobile/.git was never created (`create-expo-app` skipped git because it is inside a repo).
- Empty dirs not created in git: `supabase/migrations`, `supabase/tests`, `supabase/functions/tests`, `mobile/modules`. Owners create them.

## Not done

- Real device or cloud behavior (Supabase, DeviceCheck, Play Integrity, push) is untested; nothing was run against any service.
- `deno fmt` is not enforced; stubs are not fmt-clean (no deno.json added).

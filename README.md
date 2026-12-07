# Curb

Curb is a Berkeley curbside freebie alert app. Someone photographs a free item on the curb, and
people nearby get a push notification. Expo (React Native) app plus a Supabase backend.

Full spec: `docs/SPEC.md`. Sub agent prompts: `docs/PROMPTS.md`.

## Folder map

- `shared/contracts.ts` single source of shared types and names
- `scripts/sync-contracts.sh` copies the contracts into `mobile/` and `supabase/functions/_shared/`
- `mobile/` Expo SDK 58 app (Expo Router, TypeScript), dev builds only
- `supabase/` config, migrations, seed, pgTAP tests, Edge Functions
- `docs/` spec, prompts, release docs

## Contracts

Edit only `shared/contracts.ts`, then run `bash scripts/sync-contracts.sh`. Never edit the
generated copies.

## Web app

The same app runs in a browser, so iPhone users can use Curb without the App Store. On the web
you can browse, post and manage your settings; alerts are not available there yet.

- Run it locally: `cd mobile && npm run web` (reads `mobile/.env` like the native app).
- Build it: fill in `mobile/.env` first (its values are baked into the build), then
  `cd mobile && npx expo export --platform web`. The site lands in `mobile/dist/`. Host that
  folder on any static host over HTTPS, and send unknown paths to `index.html`.
- The camera and location only work over HTTPS (or on `localhost`), so test on a phone through
  the hosted HTTPS address, not a plain `http://` LAN address.
- Install on an iPhone: open the site in Safari, tap Share, then Add to Home Screen. Curb then
  opens full screen from its own icon.

## Workstream order

WS0 foundation, then WS1 to WS6 in parallel (database, device trust, post pipeline, push and
cron, app screens, release kit), then WS7 integration.

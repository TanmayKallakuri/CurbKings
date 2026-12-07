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

## Workstream order

WS0 foundation, then WS1 to WS6 in parallel (database, device trust, post pipeline, push and
cron, app screens, release kit), then WS7 integration.

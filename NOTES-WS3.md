# NOTES-WS3

Post pipeline: `_shared/vision.ts`, `_shared/categories.ts`, `_shared/locationChecks.ts`, `create-post/`.

## Files

- `supabase/functions/_shared/{vision,categories,locationChecks}.ts` (stubs replaced, signatures kept)
- `supabase/functions/create-post/index.ts`, `create-post/alert.ts`
- `supabase/functions/tests/post_location.test.ts`, `post_vision.test.ts`, `post_alert.test.ts`
- `supabase/functions/tests/fixtures/vision_*.json` (8 hand-made Vision responses)

## Deviations and decisions

- `create-post/alert.ts` is an extra file inside `create-post/` (allowed by the ownership glob). It holds `buildAlert` and `formatDistance` so the alert text can be unit tested without booting the function.
- `vision.ts` exports two extra helpers, `isUnsafe` and `parseVisionResponse`, so the SPEC section 9 rule and the response parsing can be tested without network. `analyzePhoto` keeps the spec signature.
- Vision auth: API key passed as `?key=` on `https://vision.googleapis.com/v1/images:annotate`. Google's reference pages (fetched) confirm the endpoint, the `requests[].image.content` / `features[].type` / `maxResults` request shape, and the `safeSearchAnnotation` / `labelAnnotations` / per-image `error` response shape. They do NOT state how an API key is passed; `?key=` is from my knowledge of the Vision quickstart. Unverified against a real key.
- Vision failures (HTTP error, per-image `error`, missing `safeSearchAnnotation`) throw, so create-post returns 500 rather than letting an unchecked photo through. Error messages never include the key or the URL.
- Close-range alert body: distance below 0.1 mi renders as "Under 0.1 mi away. Tap to see it." instead of "About under 0.1 mi away." (ungrammatical). Otherwise the body is exactly "About {x.x} mi away. Tap to see it."
- Attestation: only `INTEGRITY_MODE=log` lets a failed attestation continue. Unset or any other value behaves as `enforce`. Failure is logged (platform and reason only, no tokens).
- `moderation_events.labels` stores all label descriptions Vision returned (not only those above the score floor); `safe_search` stores the full safe-search object.
- Photo is not deleted on `bad_photo` (spec only names `unsafe_image` and `not_an_item`); `photos_to_delete` sweeps unreferenced objects after 24 h.
- A failing `notification_log` insert after the post exists is logged (message only) and does not fail the request; the post is already live and alerts already sent. An unexpected throw earlier returns 500 per spec.
- A missing or malformed JSON body or missing top-level fields returns 400 `{ error: 'bad_request' }`; a missing device returns 403 `{ error: 'device_not_found' }`.
- `withSupabase` is used as in the WS0 stub (`Deno.serve(withSupabase({ auth: 'user' }, handler))`); Context7 docs show the `export default { fetch: withSupabase(...) }` form too. `ctx.userClaims.id` is the auth user id, `ctx.supabaseAdmin` the admin client, both per the docs. The `export default` form was not tried.
- supabase-js storage: `.from(bucket).download(path)` returns `{ data: Blob, error }` and `.remove([paths])`, per docs.
- `recent_post_counts` returns a table; the code accepts either an array of one row or a bare object.

## Verified (all run, real output)

- `deno check` on all 8 own files: pass (includes `create-post/index.ts` against the current `attestation.ts` and `push.ts` bodies).
- `deno test --allow-read --allow-env tests/post_location.test.ts tests/post_vision.test.ts tests/post_alert.test.ts`: 23 passed, 0 failed.
- `deno lint` on own files: clean.

## Not verified

- No real call to Google Vision, Supabase, Storage, or Expo. `create-post/index.ts` as a whole (steps 1 to 11 against a real database and the real `_shared/attestation.ts` / `push.ts` bodies) was type-checked only, not run. The SQL RPC behavior is assumed from SPEC section 4.
- The `?key=` auth form for Vision (see above).
- `code-sanity-checker` was not run by this workstream; the orchestrator may want it on `create-post/index.ts`.

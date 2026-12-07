# NOTES-WS9: Gemini as a second photo-analysis provider

## What changed

- `supabase/functions/_shared/gemini.ts` (new): `analyzeWithGemini(bytes)` and `parseGeminiResponse(json)`. Returns the safe-search likelihoods, labels and a `blocked` flag; it does not compute `unsafe`.
- `supabase/functions/_shared/vision.ts`: `analyzePhoto` now dispatches on `VISION_PROVIDER` (`google_vision` or `gemini`; unset or empty means `google_vision`; anything else throws `vision_provider_invalid`). The Google Vision body is the previous `analyzePhoto`, renamed `analyzeWithGoogleVision` and otherwise untouched. For Gemini, `unsafe = blocked || isUnsafe(safeSearch)` using the unchanged rule. The unsafe rule stays in `vision.ts` so the two files do not import each other.
- `supabase/functions/_shared/categories.ts`: exports `LABEL_VOCABULARY` (flattened from the existing map). `categoryFromLabels` is unchanged.
- `supabase/functions/.env.example`: `VISION_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_API_URL` (empty).
- Tests: `tests/post_gemini.test.ts` plus `tests/fixtures/gemini_*.json` (8 files). `create-post/index.ts` needed no change.

## Verified against official docs (via Context7 index of ai.google.dev, May 2026 content)

- Endpoint form: `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, key in the `x-goog-api-key` header (https://ai.google.dev/gemini-api/docs/generate-content/image-understanding, https://ai.google.dev/api).
- Inline JPEG part in REST: `{"inline_data": {"mime_type": "image/jpeg", "data": "<base64>"}}`, inline request limit 20 MB (image-understanding page).
- JSON output: `generationConfig.responseMimeType = "application/json"`; `generationConfig.responseJsonSchema` exists; `responseSchema` is marked deprecated in favor of `responseFormat` (https://ai.google.dev/api/generate-content). `temperature` is a `generationConfig` field.
- Safety surfacing: `promptFeedback.blockReason` (values SAFETY, OTHER, BLOCKLIST, PROHIBITED_CONTENT, IMAGE_SAFETY; no candidates returned when set); `candidates[].finishReason` of `SAFETY` means blocked content is not returned (https://ai.google.dev/api/generate-content, https://ai.google.dev/gemini-api/docs/generate-content/safety-settings).
- Safety settings: default threshold is OFF for Gemini 2.5 and later, so the model is not filtering by default. I therefore send no `safetySettings` (nothing to relax). Thresholds `BLOCK_NONE` and `OFF` exist (same page).
- Model: `gemini-3.1-flash-lite` is the stable code of a Flash-Lite model and the Gemini 3 FAQ states it has a free tier (https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite, https://ai.google.dev/gemini-api/docs/generate-content/gemini-3). It is the default for `GEMINI_MODEL`; set the env var to override. Nothing is thrown when `GEMINI_MODEL` is unset because a cited default exists.
- Free tier data use: the pricing page lists "Used to improve our products: Yes" for the free tier (https://ai.google.dev/gemini-api/docs/pricing, seen on the 2.5 Flash-Lite table; I did not see the 3.1 row).

## Not verified

- Exact free-tier rate limits for `gemini-3.1-flash-lite` (requests per minute or day): not found in what I retrieved.
- Whether `responseJsonSchema` honors `enum` and `maxItems` for this model. If it does not, the reply is still validated and out-of-vocabulary labels dropped, but a schema-ignoring reply would fail with `gemini_bad_response`.
- `finishReason` values MAX_TOKENS, RECITATION, LANGUAGE, OTHER and SPII are not treated as unsafe (SPII is about personal data, not image content); with no usable text they fail closed as `gemini_bad_response`. Only SAFETY, PROHIBITED_CONTENT, BLOCKLIST and IMAGE_SAFETY (finish or block reason) mean unsafe.
- Behavior on a real unsafe photo. No real Gemini call was made. The first live test should use a harmless photo plus one the owner knows is borderline.
- The safe-search fields: when Gemini blocks, I return `adult: VERY_LIKELY` and the rest `UNKNOWN` so the existing rule fires. The `moderation_events.safe_search` row for that case therefore says "adult" even if the real reason was gore. Fine for the pilot, worth knowing when reading the table.
- A `promptFeedback.blockReason` of `OTHER` (or an unspecified one) is not treated as unsafe; it throws `gemini_bad_response` (post fails, no strike).

## Behavior notes

- Fail closed: HTTP error -> `gemini_http_<status>`, fetch error -> `gemini_network_error`, no candidate, non-JSON, missing or invalid fields, unparseable body -> `gemini_bad_response`. Messages are fixed strings; the URL, key and model text are never included. `create-post` turns a throw into a 500, so the user's post fails and no photo gets through unchecked.
- `is_item: false` returns `labels: []`, so `categoryFromLabels` gives null and create-post rejects with `not_an_item` (no strike).
- Labels are matched to the vocabulary case-insensitively and normalized to the canonical casing; scores are clamped to 0..1.
- `GEMINI_API_URL` overrides the base (`.../models`); the code appends `/{model}:generateContent`.

## Trade-offs for the owner

- Privacy: on the free tier Google may use submitted content to improve its products. Before public use, add to the privacy policy (do not forget it is not edited here): "Photos you post are sent to Google's Gemini API for automated safety and category checks. Under Google's free-tier terms, Google may use this content to improve its products. We do not send your name, email or device identifiers with the photo."
- Less deterministic: verdicts come from a language model. The same photo can occasionally get a different answer, and the tuning loop in SPEC section 9 (adding labels after reading `not_an_item` events) works differently: the model is told to choose from the label list, so the list still matters, but misses will also come from the model's judgement.
- Quota: free quotas can change. A 429 makes posting fail closed (users see a failure) until the quota resets.
- No strike is applied on provider errors, only on an unsafe verdict.

## Owner steps

1. Create an API key in Google AI Studio (https://aistudio.google.com) without linking a billing account (keeps you on the free tier).
2. Set Edge Function secrets: `VISION_PROVIDER=gemini`, `GEMINI_API_KEY=<key>`, and optionally `GEMINI_MODEL` (defaults to `gemini-3.1-flash-lite`).
3. Update the privacy policy with the sentence above.
4. To go back, unset `VISION_PROVIDER` (or set `google_vision`).

## Checks run (from `supabase/functions`)

- `deno check` on every `.ts` file: pass.
- `deno lint`: clean (26 files).
- `deno test --allow-env --allow-read tests/`: 89 passed, 0 failed (77 baseline + 12 new).

## Model default (orchestrator relay vs. what I saw)

The orchestrator relayed that the models page lists gemini-3.5-flash-lite, gemini-3.1-flash-lite and gemini-2.5-flash-lite, and suggested defaulting to gemini-3.5-flash-lite (free status inferred from the pricing page). My own Context7 lookup returned an explicit statement in the Gemini 3 FAQ that `gemini-3.1-flash-lite` has a free tier in the Gemini API, so the default stays `gemini-3.1-flash-lite`. Free status of 3.5 is inferred only, and daily limits for either are unknown. To switch, set `GEMINI_MODEL=gemini-3.5-flash-lite` or change `DEFAULT_MODEL` in `gemini.ts`.

The `x-goog-api-key` header for generateContent is confirmed by curl examples for `models/...:generateContent` in the image-understanding page (not only the Interactions API). The REST `inline_data` / `mime_type` snake_case form is what those curl examples use; proto3 JSON also accepts camelCase.

## Reconciliation (orchestrator confirmation)

- Default stays `gemini-3.1-flash-lite`. `gemini-3.5-flash-lite` and `gemini-2.5-flash-lite` also exist as model ids, and the pricing page shows 3.5 Flash-Lite input as free of charge; the free status of 3.5 is inferred, not stated.
- Unsafe (`unsafe: true`): `promptFeedback.blockReason` or candidate `finishReason` of SAFETY, PROHIBITED_CONTENT, IMAGE_SAFETY, BLOCKLIST (all four values confirmed on the generate-content reference). Tested for both positions.
- Fail closed with `gemini_bad_response` and no strike: blockReason OTHER / BLOCK_REASON_UNSPECIFIED, finishReason MAX_TOKENS, RECITATION, LANGUAGE, OTHER, SPII (SPII is a confirmed value, kept non-unsafe because it is personal-information detection). Tested.
- Field casing: kept snake_case `inline_data` / `mime_type`, the form in Context7's generateContent REST curl examples. Not changed on the relay alone.
- Counts below: tests 91 passed.

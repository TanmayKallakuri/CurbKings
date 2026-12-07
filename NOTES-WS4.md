# NOTES-WS4

Files: `supabase/functions/_shared/push.ts`, `supabase/functions/cron-tick/index.ts`, `supabase/functions/tests/push_chunking.test.ts`.

## Deviations from the spec text

- Receipt chunk size is 1000, not 300. The current Expo docs (sending-notifications) list `PUSH_TOO_MANY_RECEIPTS` at more than 1000 ids per request, and the prompt says to use the documented limit. It is one constant (`RECEIPT_CHUNK`) in push.ts; the tests assert 1000. Spec sections 2 and 5 still say 300 and should be updated.
- `fetchReceipts` skips a chunk whose HTTP request fails (no entries for those ids). Their log rows keep `receipt_checked_at` null, so the next tick retries them until the 23 h window closes.
- Nudge retry rule: `mark_nudge_sent` is called unless the ticket failed with no `details.error` (a transport or HTTP failure, i.e. transient). A transient failure is not marked, so the next tick retries; a permanent ticket error (for example `DeviceNotRegistered`) is marked sent and logged with that error, so it does not retry every 15 minutes. No log row is written for unmarked posts.
- `nudged` counts nudges whose ticket was ok.
- Photos: after a chunk's `storage.remove` returns without error, the whole chunk's paths are passed to `mark_photos_deleted`. Storage `remove` returns only the objects that existed, so using its returned list would leave already-missing objects in `photos_to_delete()` forever.
- `photos_to_delete` is handled whether the RPC returns plain strings or `{ photo_path }` objects, since the SQL (WS-db) was not available to check.
- Ticket-level `DeviceNotRegistered` does not clear `push_token`; only receipts do, as specified.
- Test file is `push_chunking.test.ts` (matches `push_*.test.ts`). It imports `jsr:@std/assert@1`; there is no deno.json in the repo.
- Expo docs list headers `accept`, `accept-encoding: gzip, deflate`, `content-type`; no auth header is required, so none is sent.
- The prompt's step 3 says "mark_photos_deleted with the removed paths"; see photos note above.

## Not verified

- cron-tick was type-checked and linted only. It was not run against a database or Storage, and the internal SQL functions did not exist yet, so the RPC return shapes (`posts_due_for_nudge` rows, `expire_posts` scalar) are assumed from the spec table.
- `withSupabase` default export vs `Deno.serve(...)` wrapping follows the WS0 stub; not run.
- The getReceipts request body shape `{ ids: [...] }` and response `{ data: { [id]: receipt } }` come from my knowledge of Expo's format, not re-confirmed in the docs this session (the docs query only confirmed the 1000-id limit and the send endpoint). No real call was made.

# Two phone field test

Source: SPEC section 14. Run this before inviting anyone. Use your Android phone (Phone A) and a friend's iPhone (Phone B). Step 7 needs a third device or a second install. Use a development build with `INTEGRITY_MODE = log`.

Fill in the Result column with PASS or FAIL and write what you saw in Notes.

## Before you start

- [ ] Local stack or dev project running, functions deployed or served, seed data loaded.
- [ ] Both phones have the development build installed and can reach the backend.
- [ ] You have the Supabase SQL editor open.
- [ ] Set short timings (see SQL below).

## SQL snippets

Run these in the Supabase SQL editor.

Short timings for the nudge test (step 6):

```sql
update public.app_config
set nudge_after_minutes = 5,
    expire_after_minutes = 10
where id = 1;
```

Put timings back to the defaults when done:

```sql
update public.app_config
set nudge_after_minutes = 1440,
    expire_after_minutes = 2880
where id = 1;
```

Check the current settings:

```sql
select * from public.app_config;
```

Find your test devices:

```sql
select id, platform, hardware_hash, strikes, banned_until, devicecheck_pending_ban, last_seen_at
from public.devices
order by last_seen_at desc
limit 10;
```

Ban a test device (replace the id):

```sql
update public.devices
set banned_until = now() + interval '30 days'
where id = 'DEVICE-UUID-HERE';
```

Android reinstall ban, so it survives a reinstall (replace the hash from the query above):

```sql
insert into public.device_bans (hardware_hash, banned_until, reason)
values ('HARDWARE-HASH-HERE', now() + interval '30 days', 'field test')
on conflict (hardware_hash) do update
set banned_until = excluded.banned_until;
```

iPhone reinstall ban (sets the flag so the next register writes the DeviceCheck bit):

```sql
update public.devices
set devicecheck_pending_ban = true
where id = 'DEVICE-UUID-HERE';
```

Unban a test device (replace the id and the hash):

```sql
update public.devices
set banned_until = null, strikes = 0, devicecheck_pending_ban = false
where id = 'DEVICE-UUID-HERE';

delete from public.device_bans
where hardware_hash = 'HARDWARE-HASH-HERE';
```

Note: the iPhone ban is stored on Apple's servers once the pending write has happened, and cannot be undone from SQL. It fades after about 30 to 60 days. Do the iPhone half of step 10 only if you accept that, or skip it and test Android only.

See what the moderation check decided:

```sql
select created_at, decision, labels, photo_path
from public.moderation_events
order by created_at desc
limit 20;
```

Find a post and its counts:

```sql
select id, category, status, not_here_count, report_count, nudge_due_at, expires_at
from public.posts
order by created_at desc
limit 10;
```

Restore a hidden post (step 8):

```sql
select public.admin_restore_post('POST-UUID-HERE');
```

Force the nudge to run now instead of waiting up to 15 minutes. Either wait for the schedule, or call `cron-tick` by hand with the secret key (do not paste the key into this file).

## Script

| # | Do this | Expect | Result | Notes |
|---|---|---|---|---|
| 1 | Fresh install on both phones. Open the app. | Welcome screen with three community rules and the contact email. Location and notification permission prompts. Both granted, then the feed opens. | | |
| 2 | Phone A posts a real item. Phone B stands about 300 m away with the app opened recently. | Phone B gets the alert within 10 seconds. Title like "Free furniture nearby". Tapping opens the post. | | |
| 3 | On Phone B set radius to 0.25 mi. Walk about 700 m away. Open the app once there. Phone A makes a new post. | Phone B gets no alert. | | |
| 4 | On Phone B turn off Furniture. Phone A posts a furniture item, then a kitchen item. | No alert for furniture. Alert for kitchen. | | |
| 5 | Phone A takes a photo of a poster or a screen. | Rejected with "We couldn't see an item in that photo. Try again with the item in frame." A `not_an_item` row appears in `moderation_events`. No strike. | | |
| 6 | Run the short timings SQL. Phone A posts an item. Wait about 5 to 20 minutes. | Phone A gets "Is it still there?". Tap Still there: the post stays live and a new nudge comes about 5 minutes later. At the next nudge tap Gone: the post ends. Phone A is never told when Phone B taps Not here. | | |
| 7 | Phone A posts. Phone B and a third device, both within 200 m of the item, each tap Not here. | After the second vote the post disappears from the feed. Phone A gets no notification. | | |
| 8 | Phone B reports a post. Do the same from two more devices. | After three reports from different devices the post is hidden. Run `admin_restore_post` and it comes back. | | |
| 9 | On Android turn on a mock location app. Try to post. | Posting fails with "Turn off location spoofing to post." | | |
| 10 | Ban a device with the SQL above. Uninstall and reinstall the app. | The device is still banned (Android: by hardware hash. iPhone: only after the pending write has happened). Banned screen shows the end date and contact email. | | |
| 11 | In Settings tap Delete my data. Close and reopen the app. | Fresh device: welcome screen again, and the old posts are gone. | | |

## After the test

- [ ] Put the timings back to 1440 and 2880.
- [ ] Unban every test device.
- [ ] Write down failures. Steps 1 to 9 must pass before the private pilot.
- [ ] Note that step 8 needs three devices. If you only have three, reuse the third device from step 7.

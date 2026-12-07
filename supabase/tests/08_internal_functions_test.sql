begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

delete from public.devices;
update public.app_config
set nudge_after_minutes = 1440, expire_after_minutes = 2880,
    max_lifetime_minutes = 10080, photo_retention_minutes = 4320;

insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['1', '2', '3']) n;

-- 1 and 2 share a hardware hash. 3 has notifications off.
insert into public.devices (id, auth_user_id, platform, hardware_hash, push_token, radius_m, notify_enabled) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android', 'hh-shared',
   'ExponentPushToken[one]', 800, true),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'android', 'hh-shared',
   'ExponentPushToken[two]', 1200, true),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'ios', null,
   'ExponentPushToken[three]', 1200, false);

set local role service_role;
select isnt(
  public.create_post_row('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001/new.jpg',
    'furniture', array['Furniture', 'Chair'], 37.86440, -122.25860),
  null,
  'create_post_row returns the new post id'
);
reset role;

select results_eq(
  $$select status, category, labels, radius_m, confirmed_at, nudge_due_at, nudge_sent_at, expires_at
    from public.posts where photo_path = '10000000-0000-4000-8000-000000000001/new.jpg'$$,
  $$values ('live'::text, 'furniture'::text, array['Furniture', 'Chair'], 800, now(),
    now() + interval '1440 minutes', null::timestamptz, now() + interval '2880 minutes')$$,
  'the new post is live, takes the poster radius and its timings from app_config'
);
select ok(
  (select extensions.st_equals(location::extensions.geometry,
     extensions.st_setsrid(extensions.st_makepoint(-122.25860, 37.86440), 4326))
   from public.posts where photo_path = '10000000-0000-4000-8000-000000000001/new.jpg'),
  'the exact capture point is stored'
);

set local role service_role;
select throws_ok(
  $$select public.create_post_row('20000000-0000-4000-8000-000000000001', 'a/b.jpg', 'weapons', '{}', 37.8644, -122.2586)$$,
  'P0001', 'invalid_category',
  'an unknown category is rejected'
);
select throws_ok(
  $$select public.create_post_row(gen_random_uuid(), 'a/c.jpg', 'books', '{}', 37.8644, -122.2586)$$,
  'P0001', 'device_not_found',
  'an unknown device is rejected'
);
reset role;

insert into public.posts (
  id, device_id, photo_path, category, location, radius_m, status,
  created_at, nudge_due_at, nudge_sent_at, expires_at, ended_at, photo_deleted_at
)
select v.id::uuid, v.device_id::uuid, v.id || '.jpg', 'books',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, v.status,
  now() - v.age, now() + v.nudge_in, now() - v.nudge_sent_ago, now() + interval '1 day',
  now() - v.ended_ago, now() - v.photo_deleted_ago
from (values
  -- id, device, status, age, nudge_in, nudge_sent_ago, ended_ago, photo_deleted_ago
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'live',
   interval '2 hours', interval '1 day', null::interval, null::interval, null::interval),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'expired',
   interval '2 days', interval '1 day', null, interval '1 day', null),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 'live',
   interval '30 minutes', interval '1 day', null, null, null),
  ('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000002', 'live',
   interval '25 hours', interval '-1 minute', null, null, null),
  ('30000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000002', 'live',
   interval '25 hours', interval '-1 minute', interval '1 minute', null, null),
  ('30000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000003', 'live',
   interval '25 hours', interval '-1 minute', null, null, null),
  ('30000000-0000-4000-8000-000000000014', '20000000-0000-4000-8000-000000000002', 'gone',
   interval '25 hours', interval '-1 minute', null, interval '1 hour', null),
  -- was due, then the poster tapped Still there before cron-tick marked the nudge sent
  ('30000000-0000-4000-8000-000000000015', '20000000-0000-4000-8000-000000000002', 'live',
   interval '25 hours', interval '1 day', null, null, null),
  ('30000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000003', 'gone',
   interval '5 days', interval '1 day', null, interval '4 days', null),
  ('30000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000003', 'gone',
   interval '5 days', interval '1 day', null, interval '4 days', interval '1 day'),
  ('30000000-0000-4000-8000-000000000023', '20000000-0000-4000-8000-000000000003', 'hidden',
   interval '5 days', interval '1 day', null, null, null)
) as v (id, device_id, status, age, nudge_in, nudge_sent_ago, ended_ago, photo_deleted_ago);

insert into storage.objects (bucket_id, name, created_at) values
  ('post-photos', 'orphan/old.jpg', now() - interval '2 days'),
  ('post-photos', 'orphan/fresh.jpg', now() - interval '1 hour'),
  ('post-photos', '30000000-0000-4000-8000-000000000001.jpg', now() - interval '2 days');

set local role service_role;

select results_eq(
  $$select last_hour, last_day from public.recent_post_counts('20000000-0000-4000-8000-000000000001', null)$$,
  $$values (1, 2)$$,
  'recent_post_counts counts the device''s own posts by hour and day'
);
select results_eq(
  $$select last_hour, last_day from public.recent_post_counts('20000000-0000-4000-8000-000000000001', 'hh-shared')$$,
  $$values (2, 3)$$,
  'recent_post_counts adds posts from devices with the same hardware hash'
);

select results_eq(
  'select post_id, device_id, push_token, category from public.posts_due_for_nudge()',
  $$values ('30000000-0000-4000-8000-000000000011'::uuid, '20000000-0000-4000-8000-000000000002'::uuid,
    'ExponentPushToken[two]'::text, 'books'::text)$$,
  'only the live, unsent, due post of a poster with notifications on needs a nudge'
);
select lives_ok(
  $$select public.mark_nudge_sent('30000000-0000-4000-8000-000000000011')$$,
  'mark_nudge_sent runs'
);
select is_empty(
  'select 1 from public.posts_due_for_nudge()',
  'a sent nudge is not due again'
);

select lives_ok(
  $$select public.mark_nudge_sent('30000000-0000-4000-8000-000000000015'),
      public.mark_nudge_sent('30000000-0000-4000-8000-000000000014')$$,
  'mark_nudge_sent runs on a re-confirmed post and on an ended post'
);
reset role;
select results_eq(
  $$select id, nudge_sent_at from public.posts
    where id in ('30000000-0000-4000-8000-000000000014', '30000000-0000-4000-8000-000000000015')
    order by id$$,
  $$values ('30000000-0000-4000-8000-000000000014'::uuid, null::timestamptz),
           ('30000000-0000-4000-8000-000000000015'::uuid, null::timestamptz)$$,
  'mark_nudge_sent leaves a just re-confirmed post (so it gets its next nudge) and an ended post untouched'
);
set local role service_role;

-- Only this test's paths, so objects already in the local bucket do not matter.
select set_eq(
  $$select photo_path from public.photos_to_delete()
    where photo_path like '30000000-%' or photo_path like 'orphan/%'
       or photo_path like '10000000-0000-4000-8000-00000000000_/%'$$,
  array['30000000-0000-4000-8000-000000000021.jpg', 'orphan/old.jpg'],
  'photos of posts ended past retention, and unreferenced objects older than 24 hours'
);

select lives_ok(
  $$select public.mark_photos_deleted(array['30000000-0000-4000-8000-000000000021.jpg', 'orphan/old.jpg'])$$,
  'mark_photos_deleted runs'
);
reset role;

select is(
  (select photo_deleted_at from public.posts where id = '30000000-0000-4000-8000-000000000021'),
  now(),
  'mark_photos_deleted stamps photo_deleted_at'
);

select * from finish();
rollback;

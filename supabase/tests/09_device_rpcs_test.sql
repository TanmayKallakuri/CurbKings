begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

delete from public.devices;
delete from public.device_bans;

insert into auth.users (id, aud, role, is_anonymous) values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', true);

insert into public.devices (id, auth_user_id, platform, hardware_hash) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android', 'hh-one'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'ios', null);

insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'one.jpg', 'books',
   'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, now() + interval '1 day', now() + interval '2 days'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'two.jpg', 'books',
   'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, now() + interval '1 day', now() + interval '2 days');
insert into public.not_here_votes (post_id, device_id)
values ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001');

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select results_eq(
  'select device_id, status, banned_until, notify_enabled, radius_m, categories, strikes from public.my_device()',
  $$values ('20000000-0000-4000-8000-000000000001'::uuid, 'ok'::text, null::timestamptz, true, 1200,
    array['furniture','electronics','kitchen','books','clothing','decor','sports','kids','plants','other'], 0)$$,
  'my_device returns the caller''s settings'
);

select lives_ok(
  $$select public.update_my_settings(800, array['books', 'plants'], false)$$,
  'valid settings are accepted'
);
select results_eq(
  'select radius_m, categories, notify_enabled from public.my_device()',
  $$values (800, array['books', 'plants'], false)$$,
  'settings are saved'
);

select throws_ok($$select public.update_my_settings(1000, array['books'], true)$$,
  'P0001', 'invalid_radius', 'a radius outside 400, 800, 1200, 1600 is rejected');
select throws_ok($$select public.update_my_settings(null, array['books'], true)$$,
  'P0001', 'invalid_radius', 'a missing radius is rejected');
select throws_ok($$select public.update_my_settings(400, array[]::text[], true)$$,
  'P0001', 'invalid_categories', 'an empty category list is rejected');
select throws_ok($$select public.update_my_settings(400, array['books', 'weapons'], true)$$,
  'P0001', 'invalid_categories', 'an unknown category is rejected');
select throws_ok($$select public.update_my_settings(400, array['books', null], true)$$,
  'P0001', 'invalid_categories', 'a null category is rejected');

select lives_ok(
  $$select public.update_my_location(37.86440, -122.25860)$$,
  'a location update is accepted'
);
reset role;
select ok(
  (select extensions.st_equals(alert_location::extensions.geometry,
       extensions.st_setsrid(extensions.st_makepoint(-122.25860, 37.86440), 4326))
     and alert_location_at = now() and last_seen_at = now()
   from public.devices where id = '20000000-0000-4000-8000-000000000001'),
  'update_my_location stores the point and stamps alert_location_at and last_seen_at'
);
set local role authenticated;

select throws_ok($$select public.update_my_location(37.86440, 200)$$,
  'P0001', 'invalid_location', 'an impossible longitude is rejected');

reset role;
update public.devices set banned_until = now() + interval '10 days'
where id = '20000000-0000-4000-8000-000000000001';
insert into public.device_bans (hardware_hash, banned_until, reason)
values ('hh-one', now() + interval '10 days', 'strikes');
set local role authenticated;

select throws_ok($$select public.update_my_settings(400, array['books'], true)$$,
  'P0001', 'banned', 'a banned device cannot change settings');
select throws_ok($$select public.update_my_location(37.86440, -122.25860)$$,
  'P0001', 'banned', 'a banned device cannot update its location');
select results_eq(
  'select status, banned_until from public.my_device()',
  $$values ('banned'::text, now() + interval '10 days')$$,
  'a banned device can still read my_device'
);

select lives_ok('select public.delete_my_data()', 'a banned device can delete its data');
reset role;

select results_eq(
  $$select
      (select count(*) from public.devices where id = '20000000-0000-4000-8000-000000000001'),
      (select count(*) from public.posts where device_id = '20000000-0000-4000-8000-000000000001'),
      (select count(*) from public.not_here_votes where device_id = '20000000-0000-4000-8000-000000000001')$$,
  $$values (0::bigint, 0::bigint, 0::bigint)$$,
  'delete_my_data removes the device row, its posts and its votes'
);
select is(
  (select count(*) from public.device_bans where hardware_hash = 'hh-one'),
  1::bigint,
  'the hardware hash ban survives delete_my_data'
);

set local role authenticated;
select throws_ok('select * from public.my_device()',
  'P0001', 'device_not_registered', 'after deleting, the user has no device');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select public.update_my_settings(400, array['books'], true)$$,
  'P0001', 'device_not_registered', 'a user without a device row cannot change settings');

reset role;
select * from finish();
rollback;

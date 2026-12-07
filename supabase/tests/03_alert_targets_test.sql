begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

delete from public.devices;

-- The poster and both posts sit at 37.86440, -122.25860. Receivers stand due north.
insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-0000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['01', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23']) n;

insert into public.devices (
  id, auth_user_id, platform, push_token, radius_m, categories, notify_enabled,
  banned_until, alert_location, alert_location_at
)
select
  ('20000000-0000-4000-8000-0000000000' || v.n)::uuid,
  ('10000000-0000-4000-8000-0000000000' || v.n)::uuid,
  'android',
  v.push_token,
  v.radius_m,
  v.categories,
  v.notify_enabled,
  now() + v.banned_for,
  case when v.lat is null then null
    else extensions.st_setsrid(extensions.st_makepoint(-122.25860, v.lat), 4326)::extensions.geography end,
  now() - v.location_age
from (values
  -- n, push_token, radius_m, categories, notify_enabled, banned_for, lat, location_age
  ('01', 'ExponentPushToken[poster]', 1200, array['furniture'], true, null::interval, 37.86440, interval '0'),
  ('11', 'ExponentPushToken[t1]', 1200, array['furniture'], true, null, 37.86890, interval '0'),
  ('12', 'ExponentPushToken[t2]', 400, array['furniture'], true, null, 37.86980, interval '0'),
  ('13', 'ExponentPushToken[t3]', 1200, array['kitchen'], true, null, 37.86710, interval '0'),
  ('14', 'ExponentPushToken[t4]', 1200, array['furniture'], true, null, 37.86710, interval '8 days'),
  ('15', 'ExponentPushToken[t5]', 1200, array['furniture'], true, interval '1 day', 37.86710, interval '0'),
  ('16', 'ExponentPushToken[t6]', 1200, array['furniture'], false, null, 37.86710, interval '0'),
  ('17', 'ExponentPushToken[t7]', 1200, array['furniture'], true, null, 37.86710, interval '0'),
  ('18', 'ExponentPushToken[t8]', 1200, array['furniture', 'books'], true, null, 37.86710, interval '0'),
  ('19', null, 1200, array['furniture'], true, null, 37.86710, interval '0'),
  ('20', 'ExponentPushToken[t10]', 1600, array['furniture'], true, null, 37.86980, interval '0'),
  ('21', 'ExponentPushToken[t11]', 1200, array['furniture'], true, interval '-1 day', 37.86710, interval '0'),
  ('22', 'ExponentPushToken[t12]', 1600, array['furniture'], true, null, 37.87611, interval '0'),
  ('23', 'ExponentPushToken[t13]', 1200, array['furniture'], true, null, null, interval '0')
) as v (n, push_token, radius_m, categories, notify_enabled, banned_for, lat, location_age);

insert into public.posts (id, device_id, photo_path, category, location, radius_m, status, nudge_due_at, expires_at)
select v.id::uuid, '20000000-0000-4000-8000-000000000001', v.id || '.jpg', 'furniture',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, v.radius_m, v.status,
  now() + interval '1 day', now() + interval '2 days'
from (values
  ('30000000-0000-4000-8000-000000000001', 1200, 'live'),
  ('30000000-0000-4000-8000-000000000002', 400, 'live'),
  ('30000000-0000-4000-8000-000000000003', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000011', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000012', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000013', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000014', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000015', 1200, 'gone'),
  ('30000000-0000-4000-8000-000000000016', 1200, 'gone')
) as v (id, radius_m, status);

-- t7 got six alerts in the last hour. t8 got five in the last hour and one two hours ago.
insert into public.notification_log (post_id, device_id, kind, sent_at)
select ('30000000-0000-4000-8000-0000000000' || f)::uuid, '20000000-0000-4000-8000-000000000017', 'alert',
  now() - interval '10 minutes'
from unnest(array['11', '12', '13', '14', '15', '16']) f;
insert into public.notification_log (post_id, device_id, kind, sent_at)
select ('30000000-0000-4000-8000-0000000000' || f)::uuid, '20000000-0000-4000-8000-000000000018', 'alert',
  case when f = '16' then now() - interval '2 hours' else now() - interval '10 minutes' end
from unnest(array['11', '12', '13', '14', '15', '16']) f;

set local role service_role;

select set_eq(
  $$select device_id from public.alert_targets('30000000-0000-4000-8000-000000000001')$$,
  array['20000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000018',
    '20000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000021']::uuid[],
  'a 1200 m post alerts exactly the eligible devices'
);

select set_eq(
  $$select device_id from public.alert_targets('30000000-0000-4000-8000-000000000002')$$,
  array['20000000-0000-4000-8000-000000000018', '20000000-0000-4000-8000-000000000021']::uuid[],
  'a 400 m post leaves out a 1600 m receiver standing 600 m away (poster radius)'
);

select is(
  (select distance_m from public.alert_targets('30000000-0000-4000-8000-000000000001')
   where device_id = '20000000-0000-4000-8000-000000000011'),
  550,
  'distance_m runs to the snapped display point, rounded to 50 (the exact point would give 500)'
);

select is(
  (select push_token from public.alert_targets('30000000-0000-4000-8000-000000000001')
   where device_id = '20000000-0000-4000-8000-000000000011'),
  'ExponentPushToken[t1]',
  'each target carries its push token'
);

select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000001'), 'never includes the poster');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000012'), 'receiver radius 400 excludes a device 600 m away');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000013'), 'a device not subscribed to the category is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000014'), 'an alert location older than 7 days is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000015'), 'a banned device is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000016'), 'a device with notifications off is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000017'), 'a device with 6 alerts in the last hour is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000019'), 'a device without a push token is excluded');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000022'), 'a device 1300 m away is outside a 1200 m post');
select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000023'), 'a device that never sent a location is excluded');

select ok(exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000018'), 'five alerts in the last hour is under the cap');
select ok(exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000021'), 'a ban that has ended no longer excludes the device');

reset role;
insert into public.notification_log (post_id, device_id, kind)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000011', 'alert');
set local role service_role;

select ok(not exists (select 1 from public.alert_targets('30000000-0000-4000-8000-000000000001')
  where device_id = '20000000-0000-4000-8000-000000000011'), 'a device already alerted for this post is not alerted again');

select is_empty(
  $$select 1 from public.alert_targets('30000000-0000-4000-8000-000000000003')$$,
  'a post that is not live has no targets'
);

reset role;
select * from finish();
rollback;

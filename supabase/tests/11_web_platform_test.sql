begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

delete from public.devices;
delete from public.device_bans;

insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['1', '2', '3']) n;

-- 1 is a web browser with no push token or hardware hash, 2 is an Android poster.
select lives_ok(
  $$insert into public.devices (id, auth_user_id, platform, push_token, alert_location, alert_location_at)
    values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'web', null,
      'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, now())$$,
  'a web device row without a push token is accepted'
);
select throws_ok(
  $$insert into public.devices (auth_user_id, platform)
    values ('10000000-0000-4000-8000-000000000003', 'desktop')$$,
  '23514', null,
  'an unknown platform is still rejected'
);

insert into public.devices (id, auth_user_id, platform, hardware_hash, push_token) values
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'android', 'hh-web-test',
   'ExponentPushToken[two]');
insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000002/android.jpg', 'books',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200,
  now() + interval '1 day', now() + interval '2 days');

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  'select device_id, status from public.my_device()',
  $$values ('20000000-0000-4000-8000-000000000001'::uuid, 'ok'::text)$$,
  'my_device works for a web device'
);
reset role;

set local role service_role;
select isnt(
  public.create_post_row('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001/web.jpg',
    'furniture', array['Furniture'], 37.86440, -122.25860),
  null,
  'a web device can create a post'
);
select results_eq(
  $$select last_hour, last_day from public.recent_post_counts('20000000-0000-4000-8000-000000000001', null)$$,
  $$values (1, 1)$$,
  'rate limit counts apply to a web device'
);
select is_empty(
  $$select device_id from public.alert_targets('30000000-0000-4000-8000-000000000001')$$,
  'a web device in range gets no alert because it has no push token'
);

select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), false,
  'web strike 1');
select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), false,
  'web strike 2');
select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), true,
  'web strike 3 bans');
reset role;

select results_eq(
  $$select strikes, banned_until, devicecheck_pending_ban from public.devices
    where id = '20000000-0000-4000-8000-000000000001'$$,
  $$values (3, now() + interval '30 days', false)$$,
  'the web device row is banned for 30 days and needs no DeviceCheck write'
);
select is(
  (select count(*) from public.device_bans),
  0::bigint,
  'a web ban writes no device_bans row because there is no hardware hash'
);

select * from finish();
rollback;

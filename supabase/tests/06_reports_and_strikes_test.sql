begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

delete from public.devices;
delete from public.device_bans;

insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['1', '2', '3', '4', '5']) n;

-- 1 is an Android poster with a hardware hash, 2 to 4 are reporters, 5 is an iPhone poster.
insert into public.devices (id, auth_user_id, platform, hardware_hash) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android', 'hh-poster'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'android', null),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'ios', null),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004', 'ios', null),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000005', 'ios', null);

insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at)
select v.id::uuid, v.device_id::uuid, v.id || '.jpg', 'other',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200,
  now() + interval '1 day', now() + interval '2 days'
from (values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000005')
) as v (id, device_id);

set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.report_post('30000000-0000-4000-8000-000000000001', 'spam'), 'reported',
  'first report is recorded');
select is(public.report_post('30000000-0000-4000-8000-000000000001', 'other'), 'already_reported',
  'one report per device per post');
select throws_ok(
  $$select public.report_post('30000000-0000-4000-8000-000000000001', 'boring')$$,
  'P0001', 'invalid_reason',
  'an unknown reason is rejected'
);
select throws_ok(
  $$select public.report_post(gen_random_uuid(), 'spam')$$,
  'P0001', 'post_not_found',
  'reporting an unknown post is rejected'
);

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(public.report_post('30000000-0000-4000-8000-000000000001', 'unsafe'), 'reported',
  'second report is recorded');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(public.report_post('30000000-0000-4000-8000-000000000001', 'not_free'), 'hidden',
  'the third report hides the post');

reset role;
select results_eq(
  $$select status, report_count from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('hidden'::text, 3)$$,
  'the post is hidden with three reports'
);

select lives_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000001')$$,
  'admin_restore_post runs'
);
select results_eq(
  $$select p.status, p.report_count,
      (select count(*) from public.reports r where r.post_id = p.id)
    from public.posts p where p.id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('live'::text, 0, 0::bigint)$$,
  'admin_restore_post makes the post live again and clears its reports'
);

select is(public.admin_confirm_report('30000000-0000-4000-8000-000000000001'), false,
  'admin_confirm_report gives the poster a strike without banning yet');
select results_eq(
  $$select p.status, d.strikes from public.posts p join public.devices d on d.id = p.device_id
    where p.id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('hidden'::text, 1)$$,
  'the confirmed post is hidden and the poster has one strike'
);

set local role service_role;
select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), false,
  'second strike does not ban');
select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), true,
  'third strike bans');
reset role;

select results_eq(
  $$select strikes, banned_until, devicecheck_pending_ban from public.devices
    where id = '20000000-0000-4000-8000-000000000001'$$,
  $$values (3, now() + interval '30 days', false)$$,
  'the Android device is banned for 30 days and needs no DeviceCheck write'
);
select is(
  (select status from public.posts where id = '30000000-0000-4000-8000-000000000002'),
  'hidden',
  'the banned device''s live posts are hidden'
);
select results_eq(
  $$select hardware_hash, banned_until, reason from public.device_bans$$,
  $$values ('hh-poster'::text, now() + interval '30 days', 'unsafe_image'::text)$$,
  'the ban is written to device_bans under the hardware hash'
);

set local role service_role;
select is(public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image'), false,
  'a strike on an already banned device does not ban again');
select is(public.add_strike('20000000-0000-4000-8000-000000000005', 'unsafe_image'), false,
  'iPhone strike 1');
select is(public.add_strike('20000000-0000-4000-8000-000000000005', 'unsafe_image'), false,
  'iPhone strike 2');
select is(public.add_strike('20000000-0000-4000-8000-000000000005', 'unsafe_image'), true,
  'iPhone strike 3 bans');
reset role;

select results_eq(
  $$select banned_until, devicecheck_pending_ban from public.devices
    where id = '20000000-0000-4000-8000-000000000005'$$,
  $$values (now() + interval '30 days', true)$$,
  'the iPhone is banned and marked for the DeviceCheck bit write'
);
select results_eq(
  $$select count(*), (select status from public.posts where id = '30000000-0000-4000-8000-000000000003')
    from public.device_bans$$,
  $$values (1::bigint, 'hidden'::text)$$,
  'no device_bans row without a hardware hash, and the iPhone post is hidden'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select status, strikes from public.my_device()$$,
  $$values ('banned'::text, 4)$$,
  'my_device reports the ban'
);
select throws_ok(
  $$select public.report_post('30000000-0000-4000-8000-000000000003', 'spam')$$,
  'P0001', 'banned',
  'a banned device cannot report'
);

reset role;
select * from finish();
rollback;

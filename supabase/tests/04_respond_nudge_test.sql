begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

delete from public.devices;
update public.app_config
set nudge_after_minutes = 1440, expire_after_minutes = 2880, max_lifetime_minutes = 10080;

insert into auth.users (id, aud, role, is_anonymous) values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', true);

insert into public.devices (id, auth_user_id, platform) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'ios');

-- Post age in hours. Every post was last confirmed at creation and was nudged an hour ago.
insert into public.posts (
  id, device_id, photo_path, category, location, radius_m, status,
  created_at, confirmed_at, nudge_due_at, nudge_sent_at, expires_at
)
select v.id::uuid, '20000000-0000-4000-8000-000000000001', v.id || '.jpg', 'decor',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, v.status,
  now() - make_interval(hours => v.age_h), now() - make_interval(hours => v.age_h),
  now() - make_interval(hours => v.age_h) + interval '1 day', now() - interval '1 hour',
  now() - make_interval(hours => v.age_h) + interval '2 days'
from (values
  ('30000000-0000-4000-8000-000000000001', 30, 'live'),
  ('30000000-0000-4000-8000-000000000002', 144, 'live'),
  ('30000000-0000-4000-8000-000000000003', 25, 'live'),
  ('30000000-0000-4000-8000-000000000004', 25, 'live'),
  ('30000000-0000-4000-8000-000000000005', 25, 'expired')
) as v (id, age_h, status);

set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.respond_nudge('30000000-0000-4000-8000-000000000001', true), 'not_yours',
  'another device cannot answer the nudge');
select is(public.respond_nudge('30000000-0000-4000-8000-000000000001', false), 'not_yours',
  'another device cannot end the post either');

reset role;
select results_eq(
  $$select status, nudge_sent_at from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('live'::text, now() - interval '1 hour')$$,
  'the post is untouched after the other device tried'
);
set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.respond_nudge('30000000-0000-4000-8000-000000000001', true), 'kept',
  'the poster answering Yes keeps the post');

reset role;
select results_eq(
  $$select status, confirmed_at, nudge_due_at, nudge_sent_at, expires_at
    from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('live'::text, now(), now() + interval '1440 minutes', null::timestamptz, now() + interval '2880 minutes')$$,
  'Yes resets confirmed_at, the next nudge (24 h) and expiry (48 h) from now'
);

select is(
  (select expires_at from public.posts where id = '30000000-0000-4000-8000-000000000002'),
  now() - interval '144 hours' + interval '2 days',
  'the 6 day old post still has its original expiry before the answer'
);
set local role authenticated;

select is(public.respond_nudge('30000000-0000-4000-8000-000000000002', true), 'kept',
  'Yes on a 6 day old post is accepted');

reset role;
select results_eq(
  $$select nudge_due_at, expires_at from public.posts where id = '30000000-0000-4000-8000-000000000002'$$,
  $$values (now() + interval '1440 minutes', now() - interval '144 hours' + interval '10080 minutes')$$,
  'expiry is capped at created_at + 7 days instead of now + 48 h'
);

update public.app_config set nudge_after_minutes = 5, expire_after_minutes = 10;
set local role authenticated;

select is(public.respond_nudge('30000000-0000-4000-8000-000000000003', true), 'kept',
  'Yes with test timings');

reset role;
select results_eq(
  $$select nudge_due_at, expires_at from public.posts where id = '30000000-0000-4000-8000-000000000003'$$,
  $$values (now() + interval '5 minutes', now() + interval '10 minutes')$$,
  'timings come from app_config'
);
set local role authenticated;

select is(public.respond_nudge('30000000-0000-4000-8000-000000000004', false), 'ended',
  'the poster answering No ends the post');

reset role;
select results_eq(
  $$select status, ended_at from public.posts where id = '30000000-0000-4000-8000-000000000004'$$,
  $$values ('gone'::text, now())$$,
  'No sets status gone and ended_at now'
);
set local role authenticated;

select is(public.respond_nudge('30000000-0000-4000-8000-000000000004', true), 'not_live',
  'an ended post cannot be kept');
select is(public.respond_nudge('30000000-0000-4000-8000-000000000005', true), 'not_live',
  'an expired post cannot be kept');
select is(public.respond_nudge(gen_random_uuid(), true), 'not_live',
  'an unknown post id returns not_live');

reset role;
update public.devices set banned_until = now() + interval '1 day'
where id = '20000000-0000-4000-8000-000000000001';
set local role authenticated;

select throws_ok(
  $$select public.respond_nudge('30000000-0000-4000-8000-000000000001', true)$$,
  'P0001', 'banned',
  'a banned poster cannot answer'
);

reset role;
select * from finish();
rollback;

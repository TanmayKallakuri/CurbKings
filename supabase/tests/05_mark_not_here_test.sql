begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

delete from public.devices;

-- Both posts sit at 37.86440, -122.25860. Voters stand due north; 0.0009 degrees is about 100 m.
insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['1', '2', '3', '4', '5']) n;

insert into public.devices (id, auth_user_id, platform)
select ('20000000-0000-4000-8000-00000000000' || n)::uuid, ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'android'
from unnest(array['1', '2', '3', '4', '5']) n;

insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at)
select v.id::uuid, '20000000-0000-4000-8000-000000000001', v.id || '.jpg', 'kitchen',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200,
  now() + interval '1 day', now() + interval '2 days'
from (values ('30000000-0000-4000-8000-000000000001'), ('30000000-0000-4000-8000-000000000002')) as v (id);

set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86665, -122.25860), 'too_far',
  'a vote from 250 m away is refused');
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86575, -122.25860), 'counted',
  'a vote from 150 m away counts');
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86575, -122.25860), 'already_voted',
  'the same device cannot vote twice');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86440, -122.25860), 'own_post',
  'the poster cannot vote on their own post');

reset role;
select results_eq(
  $$select status, not_here_count from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('live'::text, 1)$$,
  'after one vote the post is still live'
);
set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86485, -122.25860), 'removed',
  'a second distinct vote takes the post down');

reset role;
select results_eq(
  $$select status, ended_at, not_here_count from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('gone'::text, now(), 2)$$,
  'the post is gone with ended_at now and two votes'
);
select is(
  (select count(*) from public.not_here_votes where post_id = '30000000-0000-4000-8000-000000000001'),
  2::bigint,
  'one vote row per device'
);
select is_empty(
  'select 1 from public.notification_log',
  'nobody, including the poster, is notified about Not here votes'
);
set local role authenticated;

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}';
select is(public.mark_not_here('30000000-0000-4000-8000-000000000001', 37.86440, -122.25860), 'not_live',
  'a post that is already gone returns not_live');
select is(public.mark_not_here(gen_random_uuid(), 37.86440, -122.25860), 'not_live',
  'an unknown post id returns not_live');
select is(public.mark_not_here('30000000-0000-4000-8000-000000000002', 37.86616, -122.25860), 'counted',
  'a vote from 195 m away counts');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}';
select is(public.mark_not_here('30000000-0000-4000-8000-000000000002', 37.86625, -122.25860), 'too_far',
  'a vote from 205 m away is refused');
select throws_ok(
  $$select public.mark_not_here('30000000-0000-4000-8000-000000000002', null, -122.25860)$$,
  'P0001', 'invalid_location',
  'a missing latitude is rejected'
);

reset role;
update public.devices set banned_until = now() + interval '1 day'
where id = '20000000-0000-4000-8000-000000000005';
set local role authenticated;

select throws_ok(
  $$select public.mark_not_here('30000000-0000-4000-8000-000000000002', 37.86440, -122.25860)$$,
  'P0001', 'banned',
  'a banned device cannot vote'
);

reset role;
select is(
  (select not_here_count from public.posts where id = '30000000-0000-4000-8000-000000000002'),
  1,
  'refused votes do not count'
);

select * from finish();
rollback;

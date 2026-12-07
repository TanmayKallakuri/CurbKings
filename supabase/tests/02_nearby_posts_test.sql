begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

delete from public.devices;

-- Viewer V stands at 37.86440, -122.25860. One degree of latitude is about 110,990 m here.
insert into auth.users (id, aud, role, is_anonymous) values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', true);

insert into public.devices (id, auth_user_id, platform, radius_m) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android', 800),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'ios', 1200);

insert into public.posts (id, device_id, photo_path, category, location, radius_m, status, created_at, nudge_due_at, expires_at)
select v.id::uuid, v.device_id::uuid, v.id || '.jpg', 'furniture',
  extensions.st_setsrid(extensions.st_makepoint(-122.25860, v.lat), 4326)::extensions.geography,
  v.radius_m, v.status, now() - make_interval(mins => v.age_min),
  now() + interval '1 day', now() + interval '2 days'
from (values
  -- 250 m north. Snaps to 37.867, -122.259, which is about 291 m from V.
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 37.86665, 1200, 'live', 3),
  -- 600 m north, poster radius 400.
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 37.86980, 400, 'live', 1),
  -- 1000 m north, poster radius 1600, viewer radius 800.
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', 37.87341, 1600, 'live', 1),
  -- 700 m north, inside both radii.
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 37.87071, 1600, 'live', 1),
  ('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 37.86530, 1200, 'gone', 1),
  ('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', 37.86530, 1200, 'expired', 1),
  ('30000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000002', 37.86530, 1200, 'hidden', 1),
  -- 150 m north, the viewer already tapped Not here.
  ('30000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000002', 37.86575, 1200, 'live', 1),
  -- The viewer's own post, 50 m north.
  ('30000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000001', 37.86485, 800, 'live', 2),
  -- The viewer's own post, hidden by reports.
  ('30000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', 37.86485, 800, 'hidden', 1)
) as v (id, device_id, lat, radius_m, status, age_min);

insert into public.not_here_votes (post_id, device_id)
values ('30000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000001');

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select results_eq(
  'select id from public.nearby_posts(37.86440, -122.25860)',
  array['30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000009',
    '30000000-0000-4000-8000-000000000001']::uuid[],
  'returns the live posts inside both radii, newest first (not insert order)'
);

select results_eq(
  $$select round(display_lat::numeric, 6), round(display_lng::numeric, 6)
    from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values (37.867::numeric, -122.259::numeric)$$,
  'display point is the exact location snapped to the 0.001 degree grid'
);

select is_empty(
  $$select 1 from public.nearby_posts(37.86440, -122.25860)
    where round(display_lat::numeric, 3) <> round(display_lat::numeric, 9)
       or round(display_lng::numeric, 3) <> round(display_lng::numeric, 9)$$,
  'every returned coordinate sits on the grid'
);

select is(
  (select distance_m from public.nearby_posts(37.86440, -122.25860)
   where id = '30000000-0000-4000-8000-000000000001'),
  300,
  'distance_m is measured from the display point and rounded to 50 (the exact point would give 250)'
);

select results_eq(
  'select id from public.nearby_posts(37.86440, -122.25860) where is_mine',
  array['30000000-0000-4000-8000-000000000009']::uuid[],
  'is_mine is true only for the caller''s own post'
);

select ok(
  not exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000002'),
  'poster radius 400 hides a post 600 m away'
);

select ok(
  not exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000003'),
  'viewer radius 800 hides a post 1000 m away even when the poster radius is 1600'
);

select ok(
  not exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id in ('30000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000006',
      '30000000-0000-4000-8000-000000000007', '30000000-0000-4000-8000-000000000010')),
  'gone, expired and hidden posts are not shown, not even the caller''s own hidden post'
);

select ok(
  not exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000008'),
  'a post the caller marked Not here is not shown'
);

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select ok(
  exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000008'),
  'the same post is shown to a device that did not mark it'
);

reset role;
update public.devices set radius_m = 1600 where id = '20000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';
select ok(
  exists (select 1 from public.nearby_posts(37.86440, -122.25860)
    where id = '30000000-0000-4000-8000-000000000003'),
  'raising the viewer radius to 1600 shows the 1000 m post'
);

reset role;
update public.devices set banned_until = now() + interval '1 day' where id = '20000000-0000-4000-8000-000000000001';
set local role authenticated;
select isnt_empty(
  'select 1 from public.nearby_posts(37.86440, -122.25860)',
  'a banned device can still browse'
);

select throws_ok(
  'select * from public.nearby_posts(95, -122.25860)',
  'P0001', 'invalid_location',
  'an impossible latitude is rejected'
);

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  'select * from public.nearby_posts(37.86440, -122.25860)',
  'P0001', 'device_not_registered',
  'a user without a device row gets device_not_registered'
);

reset role;
select * from finish();
rollback;

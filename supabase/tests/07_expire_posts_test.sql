begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

delete from public.devices;
update public.app_config
set nudge_after_minutes = 1440, expire_after_minutes = 2880, max_lifetime_minutes = 10080;

insert into auth.users (id, aud, role, is_anonymous)
values ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true);
insert into public.devices (id, auth_user_id, platform)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android');

insert into public.posts (
  id, device_id, photo_path, category, location, radius_m, status,
  created_at, nudge_due_at, expires_at, ended_at
)
select v.id::uuid, '20000000-0000-4000-8000-000000000001', v.id || '.jpg', 'sports',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, v.status,
  now() - v.age, now() + interval '1 day', now() + v.expires_in,
  case when v.status = 'gone' then now() - interval '3 hours' end
from (values
  -- past expires_at
  ('30000000-0000-4000-8000-000000000001', 'live', interval '49 hours', interval '-1 hour'),
  -- kept alive by nudges but older than the 7 day cap
  ('30000000-0000-4000-8000-000000000002', 'live', interval '7 days 1 hour', interval '1 day'),
  -- fresh
  ('30000000-0000-4000-8000-000000000003', 'live', interval '1 hour', interval '47 hours'),
  -- already ended
  ('30000000-0000-4000-8000-000000000004', 'gone', interval '49 hours', interval '-1 hour'),
  -- hidden for review
  ('30000000-0000-4000-8000-000000000005', 'hidden', interval '49 hours', interval '-1 hour'),
  -- two hours old, used to check the cap comes from app_config
  ('30000000-0000-4000-8000-000000000006', 'live', interval '2 hours', interval '46 hours')
) as v (id, status, age, expires_in);

set local role service_role;
select is(public.expire_posts(), 2, 'expire_posts reports two expired posts');
reset role;

select results_eq(
  $$select id, status, ended_at from public.posts
    where id in ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002')
    order by id$$,
  $$values ('30000000-0000-4000-8000-000000000001'::uuid, 'expired'::text, now()),
           ('30000000-0000-4000-8000-000000000002'::uuid, 'expired'::text, now())$$,
  'a post past expires_at and a post past the 7 day cap are expired with ended_at now'
);
select is(
  (select status from public.posts where id = '30000000-0000-4000-8000-000000000003'),
  'live',
  'a fresh post stays live'
);
select results_eq(
  $$select status, ended_at from public.posts where id = '30000000-0000-4000-8000-000000000004'$$,
  $$values ('gone'::text, now() - interval '3 hours')$$,
  'an ended post keeps its status and ended_at'
);
select is(
  (select status from public.posts where id = '30000000-0000-4000-8000-000000000005'),
  'hidden',
  'a hidden post waits for review instead of expiring'
);

set local role service_role;
select is(public.expire_posts(), 0, 'a second run finds nothing to expire');
reset role;

update public.app_config set max_lifetime_minutes = 90;
set local role service_role;
select is(public.expire_posts(), 1, 'a shorter max_lifetime_minutes in app_config expires the older live post');
reset role;

select results_eq(
  $$select id, status from public.posts
    where id in ('30000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000006')
    order by id$$,
  $$values ('30000000-0000-4000-8000-000000000003'::uuid, 'live'::text),
           ('30000000-0000-4000-8000-000000000006'::uuid, 'expired'::text)$$,
  'with a 90 minute cap the 2 hour old post expires and the 1 hour old post stays live'
);

select * from finish();
rollback;

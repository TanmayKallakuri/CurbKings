begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

delete from public.devices;
delete from public.device_bans;
delete from public.moderation_events;
update public.app_config
set photo_retention_minutes = 4320, hidden_photo_retention_minutes = 10080;

insert into auth.users (id, aud, role, is_anonymous)
select ('10000000-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', true
from unnest(array['1', '2', '3', '4', '5']) n;

-- 1 and 5 are posters, 2 to 4 are reporters.
insert into public.devices (id, auth_user_id, platform) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'android'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 'ios'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000004', 'ios'),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000005', 'web');

-- moderation_events: 90 day cleanup

insert into public.moderation_events (device_id, photo_path, decision, created_at) values
  ('20000000-0000-4000-8000-000000000001', 'purge/old.jpg', 'allowed', now() - interval '91 days'),
  (null, 'purge/old-no-device.jpg', 'unsafe', now() - interval '400 days'),
  ('20000000-0000-4000-8000-000000000001', 'purge/edge.jpg', 'not_an_item', now() - interval '89 days'),
  ('20000000-0000-4000-8000-000000000001', 'purge/new.jpg', 'allowed', now());

select results_eq(
  $$select schedule, command ~ 'public\.purge_moderation_events\(\)', active
    from cron.job where jobname = 'curb-purge-moderation-events'$$,
  $$values ('23 9 * * *'::text, true, true)$$,
  'the moderation cleanup job is scheduled once a day and active'
);
select lives_ok(
  (select command from cron.job where jobname = 'curb-purge-moderation-events'),
  'the scheduled command itself runs'
);
select results_eq(
  'select photo_path from public.moderation_events order by created_at',
  array['purge/edge.jpg', 'purge/new.jpg'],
  'rows older than 90 days are gone, newer rows stay'
);

insert into public.moderation_events (photo_path, decision, created_at) values
  ('purge/old-again.jpg', 'allowed', now() - interval '90 days 1 minute'),
  ('purge/just-inside.jpg', 'allowed', now() - interval '90 days' + interval '1 minute');
set local role service_role;
select is(public.purge_moderation_events(), 1,
  'purge_moderation_events is callable by service_role and returns how many rows it deleted');
select is(public.purge_moderation_events(), 0, 'a second run deletes nothing');
reset role;
select is(
  (select count(*) from public.moderation_events where photo_path = 'purge/just-inside.jpg'),
  1::bigint,
  'a row one minute short of 90 days is kept'
);
select ok(
  not has_function_privilege('anon', 'public.purge_moderation_events()', 'execute')
    and not has_function_privilege('authenticated', 'public.purge_moderation_events()', 'execute'),
  'client roles cannot execute purge_moderation_events'
);
select ok(
  (select prosecdef and proconfig @> array['search_path=""']
   from pg_proc where oid = 'public.purge_moderation_events()'::regprocedure),
  'purge_moderation_events is security definer with an empty search_path'
);

-- hidden_at stamping

insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at)
select v.id::uuid, v.device_id::uuid, v.id || '.jpg', 'other',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200,
  now() + interval '1 day', now() + interval '2 days'
from (values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000005'),
  ('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000005'),
  ('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000005'),
  ('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000005'),
  ('30000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000005')
) as v (id, device_id);

select is(
  (select count(*) from public.posts where hidden_at is not null), 0::bigint,
  'live posts have no hidden_at'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.report_post('30000000-0000-4000-8000-000000000001', 'spam');
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}';
select public.report_post('30000000-0000-4000-8000-000000000001', 'spam');
reset role;
select is(
  (select hidden_at from public.posts where id = '30000000-0000-4000-8000-000000000001'), null,
  'two reports do not stamp hidden_at'
);
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}';
select public.report_post('30000000-0000-4000-8000-000000000001', 'spam');
reset role;
select results_eq(
  $$select status, hidden_at from public.posts where id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('hidden'::text, now())$$,
  'the third report hides the post and stamps hidden_at'
);

-- A fourth report keeps the post hidden and must not restart the clock.
update public.posts set hidden_at = now() - interval '2 days'
where id = '30000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}';
select public.report_post('30000000-0000-4000-8000-000000000001', 'other');
reset role;
select is(
  (select hidden_at from public.posts where id = '30000000-0000-4000-8000-000000000001'),
  now() - interval '2 days',
  'a later report on an already hidden post leaves hidden_at alone'
);

select lives_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000001')$$,
  'admin_restore_post works inside the grace period'
);
select results_eq(
  $$select p.status, p.hidden_at, p.report_count,
      (select count(*) from public.reports r where r.post_id = p.id)
    from public.posts p where p.id = '30000000-0000-4000-8000-000000000001'$$,
  $$values ('live'::text, null::timestamptz, 0, 0::bigint)$$,
  'the restored post is live, has no hidden_at and no reports'
);

select public.admin_confirm_report('30000000-0000-4000-8000-000000000003');
select is(
  (select hidden_at from public.posts where id = '30000000-0000-4000-8000-000000000003'), now(),
  'admin_confirm_report stamps hidden_at on the post it hides'
);

set local role service_role;
select public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image');
select public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image');
select public.add_strike('20000000-0000-4000-8000-000000000001', 'unsafe_image');
reset role;
select results_eq(
  $$select id, status, hidden_at from public.posts
    where device_id = '20000000-0000-4000-8000-000000000001' order by id$$,
  $$values ('30000000-0000-4000-8000-000000000001'::uuid, 'hidden'::text, now()),
           ('30000000-0000-4000-8000-000000000002'::uuid, 'hidden'::text, now())$$,
  'a ban hides the device''s live posts and stamps hidden_at on each'
);

update public.posts set status = 'hidden' where id = '30000000-0000-4000-8000-000000000004';
insert into public.posts (id, device_id, photo_path, category, location, radius_m, status, nudge_due_at, expires_at)
values ('30000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000005', 'inserted-hidden.jpg',
  'other', 'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, 'hidden',
  now() + interval '1 day', now() + interval '2 days');
select results_eq(
  $$select id, hidden_at from public.posts
    where id in ('30000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000008') order by id$$,
  $$values ('30000000-0000-4000-8000-000000000004'::uuid, now()),
           ('30000000-0000-4000-8000-000000000008'::uuid, now())$$,
  'a status edit made by hand and a row inserted as hidden are stamped too'
);

-- photo cleanup for hidden posts
-- 1: hidden 8 days, 2: hidden 6 days, 3: hidden 8 days with the photo already deleted,
-- 4: hidden exactly 7 days, 5: live, 6: gone 4 days ago, 7: gone 1 day ago.

update public.posts set hidden_at = now() - interval '8 days' where id = '30000000-0000-4000-8000-000000000001';
update public.posts set hidden_at = now() - interval '6 days' where id = '30000000-0000-4000-8000-000000000002';
update public.posts set hidden_at = now() - interval '8 days', photo_deleted_at = now() - interval '1 hour'
where id = '30000000-0000-4000-8000-000000000003';
update public.posts set hidden_at = now() - interval '7 days' where id = '30000000-0000-4000-8000-000000000004';
update public.posts set status = 'gone', ended_at = now() - interval '4 days'
where id = '30000000-0000-4000-8000-000000000006';
update public.posts set status = 'gone', ended_at = now() - interval '1 day'
where id = '30000000-0000-4000-8000-000000000007';

set local role service_role;
select set_eq(
  $$select photo_path from public.photos_to_delete() where photo_path like '30000000-%'$$,
  array['30000000-0000-4000-8000-000000000001.jpg', '30000000-0000-4000-8000-000000000004.jpg',
    '30000000-0000-4000-8000-000000000006.jpg'],
  'photos of posts hidden for 7 days or more are due, next to ended posts past retention'
);
reset role;

update public.app_config set hidden_photo_retention_minutes = 7200;
set local role service_role;
select set_eq(
  $$select photo_path from public.photos_to_delete() where photo_path like '30000000-%'$$,
  array['30000000-0000-4000-8000-000000000001.jpg', '30000000-0000-4000-8000-000000000002.jpg',
    '30000000-0000-4000-8000-000000000004.jpg', '30000000-0000-4000-8000-000000000006.jpg'],
  'the grace period comes from app_config.hidden_photo_retention_minutes'
);
reset role;
update public.app_config set hidden_photo_retention_minutes = 10080;

select throws_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000001')$$,
  'P0001', 'restore_window_passed',
  'a post hidden past the grace period cannot be restored, even before cron-tick removes the photo'
);

set local role service_role;
select lives_ok(
  $$select public.mark_photos_deleted(array['30000000-0000-4000-8000-000000000001.jpg',
    '30000000-0000-4000-8000-000000000004.jpg'])$$,
  'mark_photos_deleted runs on hidden posts'
);
select set_eq(
  $$select photo_path from public.photos_to_delete() where photo_path like '30000000-%'$$,
  array['30000000-0000-4000-8000-000000000006.jpg'],
  'a hidden post whose photo is deleted is not listed again'
);
reset role;

select throws_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000001')$$,
  'P0001', 'photo_deleted',
  'a hidden post whose photo is deleted cannot be restored'
);
-- Deleted photo wins even when hidden_at says the post is still inside the grace period.
update public.posts set hidden_at = now() - interval '1 day' where id = '30000000-0000-4000-8000-000000000003';
select throws_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000003')$$,
  'P0001', 'photo_deleted',
  'the deleted photo blocks a restore whatever hidden_at says'
);
select results_eq(
  $$select id, status from public.posts
    where id in ('30000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000003') order by id$$,
  $$values ('30000000-0000-4000-8000-000000000001'::uuid, 'hidden'::text),
           ('30000000-0000-4000-8000-000000000003'::uuid, 'hidden'::text)$$,
  'a refused restore leaves the post hidden'
);

select lives_ok(
  $$select public.admin_restore_post('30000000-0000-4000-8000-000000000005'),
      public.admin_restore_post('30000000-0000-4000-8000-000000000006'),
      public.admin_restore_post(gen_random_uuid())$$,
  'admin_restore_post is still a no-op on a live post, an ended post and an unknown id'
);
select results_eq(
  $$select id, status from public.posts
    where id in ('30000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000006') order by id$$,
  $$values ('30000000-0000-4000-8000-000000000005'::uuid, 'live'::text),
           ('30000000-0000-4000-8000-000000000006'::uuid, 'gone'::text)$$,
  'the no-op leaves those posts as they were'
);

select * from finish();
rollback;

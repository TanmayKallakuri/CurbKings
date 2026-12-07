begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

delete from public.devices;

insert into auth.users (id, aud, role, is_anonymous) values
  ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true),
  ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', true);

insert into public.devices (id, auth_user_id, platform)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android');

insert into public.posts (device_id, photo_path, category, location, radius_m, status, nudge_due_at, expires_at)
select '20000000-0000-4000-8000-000000000001', v.path, 'decor',
  'SRID=4326;POINT(-122.25860 37.86440)'::extensions.geography, 1200, v.status,
  now() + interval '1 day', now() + interval '2 days'
from (values
  ('10000000-0000-4000-8000-000000000001/live.jpg', 'live'),
  ('10000000-0000-4000-8000-000000000001/gone.jpg', 'gone'),
  ('10000000-0000-4000-8000-000000000001/hidden.jpg', 'hidden')
) as v (path, status);

insert into storage.objects (bucket_id, name) values
  ('post-photos', '10000000-0000-4000-8000-000000000001/live.jpg'),
  ('post-photos', '10000000-0000-4000-8000-000000000001/gone.jpg'),
  ('post-photos', '10000000-0000-4000-8000-000000000001/hidden.jpg'),
  ('post-photos', '10000000-0000-4000-8000-000000000002/mine.jpg');

select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'post-photos'$$,
  $$values (false, 3000000::bigint, array['image/jpeg'])$$,
  'post-photos is private, 3 MB, JPEG only'
);

select results_eq(
  $$select cmd::text collate "default", array_to_string(roles, ',') collate "default" from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (qual like '%post-photos%' or with_check like '%post-photos%')
    order by cmd$$,
  $$values ('INSERT', 'authenticated'), ('SELECT', 'authenticated')$$,
  'post-photos has exactly two policies, insert and select, both for authenticated'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}';

select results_eq(
  $$select name from storage.objects
    where bucket_id = 'post-photos' and name like '10000000-0000-4000-8000-00000000000_/%'
    order by name$$,
  array['10000000-0000-4000-8000-000000000001/live.jpg'],
  'a signed in device can read only photos of live posts, not even its own orphan upload'
);

select lives_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('post-photos', '10000000-0000-4000-8000-000000000002/new.jpg')$$,
  'a device can upload into its own folder'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('post-photos', '10000000-0000-4000-8000-000000000001/sneaky.jpg')$$,
  '42501', null,
  'a device cannot upload into another device''s folder'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('post-photos', 'loose.jpg')$$,
  '42501', null,
  'a device cannot upload outside a folder'
);

-- The live photo is readable through the select policy, so these show the
-- missing update and delete policies are what stop the writes.
select is_empty(
  $$update storage.objects set metadata = '{"x": 1}'
    where name in ('10000000-0000-4000-8000-000000000001/live.jpg',
      '10000000-0000-4000-8000-000000000002/mine.jpg', '10000000-0000-4000-8000-000000000002/new.jpg')
    returning 1$$,
  'a device cannot update a readable photo or its own uploads'
);

set local storage.allow_delete_query = 'true';
select is_empty(
  $$delete from storage.objects
    where name in ('10000000-0000-4000-8000-000000000001/live.jpg',
      '10000000-0000-4000-8000-000000000002/mine.jpg', '10000000-0000-4000-8000-000000000002/new.jpg')
    returning 1$$,
  'a device cannot delete a readable photo or its own uploads'
);

reset role;
select results_eq(
  $$select count(*), count(*) filter (where metadata is not null) from storage.objects
    where bucket_id = 'post-photos' and name like '10000000-0000-4000-8000-00000000000_/%'$$,
  $$values (5::bigint, 0::bigint)$$,
  'every object is still there and unchanged'
);

set local role authenticated;
select results_eq(
  $$select count(*) from storage.objects
    where name in ('10000000-0000-4000-8000-000000000001/live.jpg', '10000000-0000-4000-8000-000000000002/new.jpg')$$,
  $$values (1::bigint)$$,
  'the uploader cannot read back its own upload until a live post uses it'
);
reset role;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is_empty(
  $$select 1 from storage.objects
    where bucket_id = 'post-photos' and name = '10000000-0000-4000-8000-000000000001/live.jpg'$$,
  'anon cannot read even a live photo'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('post-photos', 'anon/x.jpg')$$,
  '42501', null,
  'anon cannot upload'
);

reset role;
select * from finish();
rollback;

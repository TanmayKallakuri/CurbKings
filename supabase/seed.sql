-- Local development data only. Four anonymous devices around Berkeley and two live posts.
-- The auth users are placeholder rows (no credentials), so nobody can sign in as them.

insert into auth.users (
  instance_id, id, aud, role, is_anonymous,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', true, '{"provider":"anonymous","providers":["anonymous"]}', '{}',
   now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', true, '{"provider":"anonymous","providers":["anonymous"]}', '{}',
   now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000003',
   'authenticated', 'authenticated', true, '{"provider":"anonymous","providers":["anonymous"]}', '{}',
   now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000000000004',
   'authenticated', 'authenticated', true, '{"provider":"anonymous","providers":["anonymous"]}', '{}',
   now(), now(), '', '', '', '');

-- 1 and 2: Telegraph and Dwight. 3: Shattuck and Center. 4: West Berkeley toward the Marina,
-- about 2 km from Shattuck and Center and out of range of everyone else.
insert into public.devices (
  id, auth_user_id, platform, hardware_hash, push_token, app_version,
  alert_location, alert_location_at
) values
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'android', 'seed-hardware-hash-1', 'ExponentPushToken[seed-device-1]', 'seed',
   extensions.st_setsrid(extensions.st_makepoint(-122.25860, 37.86450), 4326)::extensions.geography, now()),
  ('d0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002',
   'ios', null, 'ExponentPushToken[seed-device-2]', 'seed',
   extensions.st_setsrid(extensions.st_makepoint(-122.25820, 37.86480), 4326)::extensions.geography, now()),
  ('d0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003',
   'android', 'seed-hardware-hash-3', 'ExponentPushToken[seed-device-3]', 'seed',
   extensions.st_setsrid(extensions.st_makepoint(-122.26810, 37.87030), 4326)::extensions.geography, now()),
  ('d0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004',
   'ios', null, 'ExponentPushToken[seed-device-4]', 'seed',
   extensions.st_setsrid(extensions.st_makepoint(-122.29100, 37.86900), 4326)::extensions.geography, now());

insert into public.posts (
  id, device_id, photo_path, category, labels, location, radius_m, nudge_due_at, expires_at
)
select
  v.id, v.device_id, v.photo_path, v.category, v.labels,
  extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography,
  1200,
  now() + make_interval(mins => c.nudge_after_minutes),
  now() + make_interval(mins => c.expire_after_minutes)
from public.app_config c
cross join (values
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'd0000000-0000-4000-8000-000000000001'::uuid,
   'a0000000-0000-4000-8000-000000000001/b0000000-0000-4000-8000-000000000001.jpg',
   'furniture', array['Furniture', 'Chair'], 37.86440, -122.25870),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'd0000000-0000-4000-8000-000000000003'::uuid,
   'a0000000-0000-4000-8000-000000000003/b0000000-0000-4000-8000-000000000002.jpg',
   'kitchen', array['Kitchen appliance', 'Kettle'], 37.87020, -122.26800)
) as v (id, device_id, photo_path, category, labels, lat, lng);

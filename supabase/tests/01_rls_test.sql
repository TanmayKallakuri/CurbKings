begin;
create extension if not exists pgtap with schema extensions;
select plan(92);

insert into auth.users (id, aud, role, is_anonymous)
values ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', true);

insert into public.devices (id, auth_user_id, platform, hardware_hash)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'android', 'hh-rls');

insert into public.posts (id, device_id, photo_path, category, location, radius_m, nudge_due_at, expires_at)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001/rls.jpg', 'books',
  'SRID=4326;POINT(-122.2586 37.8644)'::extensions.geography, 1200, now() + interval '1 day', now() + interval '2 days');

insert into public.device_bans (hardware_hash, banned_until, reason)
values ('hh-rls', now() + interval '1 day', 'test');
insert into public.not_here_votes (post_id, device_id)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001');
insert into public.reports (post_id, device_id, reason)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'spam');
insert into public.notification_log (post_id, device_id, kind)
values ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'alert');
insert into public.moderation_events (device_id, photo_path, decision)
values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001/rls.jpg', 'allowed');

create temp table rls_tables (t text, col text) on commit drop;
insert into rls_tables values
  ('app_config', 'posting_enabled'), ('devices', 'strikes'), ('device_bans', 'banned_until'),
  ('posts', 'status'), ('not_here_votes', 'created_at'), ('reports', 'reason'),
  ('notification_log', 'error'), ('moderation_events', 'decision');
grant select on rls_tables to anon, authenticated;

select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and exists (
        select 1 from unnest(array['anon', 'authenticated']) r,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
        where has_table_privilege(r, c.oid, p)
      )$$,
  'anon and authenticated hold no privilege on any public table, TRUNCATE included'
);

select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
      and (has_sequence_privilege('anon', c.oid, 'USAGE') or has_sequence_privilege('authenticated', c.oid, 'USAGE'))$$,
  'anon and authenticated cannot use any public sequence'
);

select is_empty(
  $$select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity$$,
  'row level security is enabled on every public table'
);

select is_empty(
  $$select tablename from pg_policies where schemaname = 'public'$$,
  'no public table has a policy'
);

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}';

select throws_ok(format('select * from public.%I', t), '42501', null,
  format('authenticated cannot select %s', t)) from rls_tables;
select throws_ok(format('insert into public.%I default values', t), '42501', null,
  format('authenticated cannot insert into %s', t)) from rls_tables;
select throws_ok(format('update public.%I set %I = %I', t, col, col), '42501', null,
  format('authenticated cannot update %s', t)) from rls_tables;
select throws_ok(format('delete from public.%I', t), '42501', null,
  format('authenticated cannot delete from %s', t)) from rls_tables;
select throws_ok(format('truncate public.%I', t), '42501', null,
  format('authenticated cannot truncate %s', t)) from rls_tables;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

select throws_ok(format('select * from public.%I', t), '42501', null,
  format('anon cannot select %s', t)) from rls_tables;
select throws_ok(format('insert into public.%I default values', t), '42501', null,
  format('anon cannot insert into %s', t)) from rls_tables;
select throws_ok(format('update public.%I set %I = %I', t, col, col), '42501', null,
  format('anon cannot update %s', t)) from rls_tables;
select throws_ok(format('delete from public.%I', t), '42501', null,
  format('anon cannot delete from %s', t)) from rls_tables;
select throws_ok(format('truncate public.%I', t), '42501', null,
  format('anon cannot truncate %s', t)) from rls_tables;

reset role;

select results_eq(
  $$select
      (select count(*) from public.app_config where posting_enabled),
      (select count(*) from public.devices where id = '20000000-0000-4000-8000-000000000001' and strikes = 0),
      (select count(*) from public.device_bans where hardware_hash = 'hh-rls'),
      (select count(*) from public.posts where id = '30000000-0000-4000-8000-000000000001' and status = 'live'),
      (select count(*) from public.not_here_votes where post_id = '30000000-0000-4000-8000-000000000001'),
      (select count(*) from public.reports where post_id = '30000000-0000-4000-8000-000000000001'),
      (select count(*) from public.notification_log where post_id = '30000000-0000-4000-8000-000000000001'),
      (select count(*) from public.moderation_events where photo_path = '10000000-0000-4000-8000-000000000001/rls.jpg')$$,
  $$values (1::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint, 1::bigint)$$,
  'every fixture row is still there after the denied writes'
);

-- Checked through grants, not by calling: on this local image a denied function call
-- from a psql session that switched role crashes the backend.
select is_empty(
  $$select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and has_function_privilege('anon', p.oid, 'execute')$$,
  'anon cannot execute any function in public'
);

select results_eq(
  $$select p.proname::text collate "default" from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and has_function_privilege('authenticated', p.oid, 'execute')
    order by 1$$,
  array['delete_my_data', 'mark_not_here', 'my_device', 'nearby_posts', 'report_post',
    'respond_nudge', 'update_my_location', 'update_my_settings'],
  'authenticated can execute exactly the eight client RPCs'
);

select is_empty(
  $$select f from unnest(array[
      'recent_post_counts', 'create_post_row', 'alert_targets', 'add_strike', 'posts_due_for_nudge',
      'mark_nudge_sent', 'expire_posts', 'photos_to_delete', 'mark_photos_deleted',
      'admin_confirm_report', 'admin_restore_post']) f
    where not exists (
      select 1 from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.proname = f
        and has_function_privilege('service_role', p.oid, 'execute')
    )$$,
  'service_role can execute every internal function'
);

select ok(
  has_function_privilege('authenticated', 'private.is_live_photo(text)', 'execute'),
  'authenticated can execute private.is_live_photo (storage select policy)'
);

select is_empty(
  $$select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and p.proname <> 'is_live_photo'
      and (has_function_privilege('authenticated', p.oid, 'execute')
        or has_function_privilege('anon', p.oid, 'execute'))$$,
  'no client role can execute the other private helpers'
);

select ok(
  not has_function_privilege('anon', 'private.is_live_photo(text)', 'execute'),
  'anon cannot execute private.is_live_photo'
);

select ok(
  not has_schema_privilege('anon', 'private', 'usage'),
  'anon has no usage on schema private'
);

select * from finish();
rollback;

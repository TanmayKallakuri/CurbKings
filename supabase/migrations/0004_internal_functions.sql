create or replace function public.recent_post_counts(p_device_id uuid, p_hardware_hash text)
returns table (last_hour int, last_day int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (count(*) filter (where p.created_at > now() - interval '1 hour'))::int,
    count(*)::int
  from public.posts p
  where p.created_at > now() - interval '1 day'
    and (
      p.device_id = p_device_id
      or p.device_id in (
        select d.id from public.devices d
        where p_hardware_hash is not null and d.hardware_hash = p_hardware_hash
      )
    );
$$;

create or replace function public.create_post_row(
  p_device_id uuid,
  p_photo_path text,
  p_category text,
  p_labels text[],
  p_lat float8,
  p_lng float8
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.app_config;
  poster_radius int;
  new_id uuid;
begin
  if p_category is null or p_category not in ('furniture','electronics','kitchen',
    'books','clothing','decor','sports','kids','plants','other') then
    raise exception 'invalid_category';
  end if;

  select radius_m into poster_radius from public.devices where id = p_device_id;
  if not found then
    raise exception 'device_not_found';
  end if;

  select * into cfg from public.app_config where id = 1;

  insert into public.posts (
    device_id, photo_path, category, labels, location, radius_m, nudge_due_at, expires_at
  ) values (
    p_device_id,
    p_photo_path,
    p_category,
    coalesce(p_labels, '{}'),
    private.make_point(p_lat, p_lng),
    poster_radius,
    now() + make_interval(mins => cfg.nudge_after_minutes),
    least(
      now() + make_interval(mins => cfg.expire_after_minutes),
      now() + make_interval(mins => cfg.max_lifetime_minutes)
    )
  )
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.alert_targets(p_post_id uuid)
returns table (device_id uuid, push_token text, distance_m int)
language sql
stable
security definer
set search_path = ''
as $$
  with post as (
    select
      p.id,
      p.device_id,
      p.category,
      p.location,
      p.radius_m,
      extensions.st_snaptogrid(p.location::extensions.geometry, 0.001)::extensions.geography as display
    from public.posts p
    where p.id = p_post_id and p.status = 'live'
  )
  select
    d.id,
    d.push_token,
    (round(extensions.st_distance(d.alert_location, post.display) / 50) * 50)::int
  -- Two checks equal one ST_DWithin at least(post.radius_m, d.radius_m); the first can use the GIST index.
  from post
  join public.devices d
    on d.id <> post.device_id
   and extensions.st_dwithin(d.alert_location, post.location, post.radius_m)
   and extensions.st_dwithin(d.alert_location, post.location, d.radius_m)
  where (d.banned_until is null or d.banned_until <= now())
    and d.notify_enabled
    and d.push_token is not null
    and d.alert_location_at > now() - interval '7 days'
    and post.category = any(d.categories)
    and not exists (
      select 1 from public.notification_log n
      where n.post_id = post.id and n.device_id = d.id and n.kind = 'alert'
    )
    and (
      select count(*) from public.notification_log n
      where n.device_id = d.id and n.kind = 'alert' and n.sent_at > now() - interval '1 hour'
    ) < 6
  order by extensions.st_distance(d.alert_location, post.location)
  limit 500;
$$;

create or replace function public.add_strike(p_device_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices;
begin
  update public.devices
  set strikes = strikes + 1
  where id = p_device_id
  returning * into d;
  if not found then
    raise exception 'device_not_found';
  end if;

  if d.strikes < 3 or d.banned_until > now() then
    return false;
  end if;

  update public.devices
  set banned_until = now() + interval '30 days',
      devicecheck_pending_ban = (platform = 'ios') or devicecheck_pending_ban
  where id = d.id;

  update public.posts
  set status = 'hidden'
  where device_id = d.id and status = 'live';

  if d.hardware_hash is not null then
    insert into public.device_bans (hardware_hash, banned_until, reason)
    values (d.hardware_hash, now() + interval '30 days', coalesce(p_reason, 'strikes'))
    on conflict (hardware_hash) do update
    set banned_until = greatest(public.device_bans.banned_until, excluded.banned_until),
        reason = excluded.reason;
  end if;

  return true;
end;
$$;

create or replace function public.posts_due_for_nudge()
returns table (post_id uuid, device_id uuid, push_token text, category text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, d.id, d.push_token, p.category
  from public.posts p
  join public.devices d on d.id = p.device_id
  where p.status = 'live'
    and p.nudge_due_at <= now()
    and p.nudge_sent_at is null
    and d.push_token is not null
    and d.notify_enabled;
$$;

create or replace function public.mark_nudge_sent(p_post_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.posts
  set nudge_sent_at = now()
  where id = p_post_id and status = 'live' and nudge_due_at <= now();
$$;

create or replace function public.expire_posts()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.app_config;
  expired int;
begin
  select * into cfg from public.app_config where id = 1;

  update public.posts
  set status = 'expired',
      ended_at = now()
  where status = 'live'
    and (
      expires_at <= now()
      or created_at + make_interval(mins => cfg.max_lifetime_minutes) <= now()
    );
  get diagnostics expired = row_count;
  return expired;
end;
$$;

create or replace function public.photos_to_delete()
returns table (photo_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.photo_path
  from public.posts p
  cross join public.app_config c
  where p.status in ('gone', 'expired')
    and p.ended_at <= now() - make_interval(mins => c.photo_retention_minutes)
    and p.photo_deleted_at is null
  union
  select o.name
  from storage.objects o
  where o.bucket_id = 'post-photos'
    and o.created_at < now() - interval '24 hours'
    and not exists (select 1 from public.posts p where p.photo_path = o.name);
$$;

create or replace function public.mark_photos_deleted(p_paths text[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.posts
  set photo_deleted_at = now()
  where photo_path = any(p_paths) and photo_deleted_at is null;
$$;

create or replace function public.admin_confirm_report(p_post_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.posts;
begin
  -- Lock the device before the post, the same order add_strike uses.
  perform 1 from public.devices d
  where d.id = (select device_id from public.posts where id = p_post_id)
  for update;

  select * into p from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found';
  end if;

  if p.status = 'live' then
    update public.posts set status = 'hidden' where id = p.id;
  end if;

  return public.add_strike(p.device_id, 'confirmed_report');
end;
$$;

create or replace function public.admin_restore_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.posts
  set status = 'live',
      report_count = 0
  where id = p_post_id and status = 'hidden';
  if found then
    delete from public.reports where post_id = p_post_id;
  end if;
end;
$$;

revoke execute on function public.recent_post_counts(uuid, text) from public, anon, authenticated;
revoke execute on function public.create_post_row(uuid, text, text, text[], float8, float8) from public, anon, authenticated;
revoke execute on function public.alert_targets(uuid) from public, anon, authenticated;
revoke execute on function public.add_strike(uuid, text) from public, anon, authenticated;
revoke execute on function public.posts_due_for_nudge() from public, anon, authenticated;
revoke execute on function public.mark_nudge_sent(uuid) from public, anon, authenticated;
revoke execute on function public.expire_posts() from public, anon, authenticated;
revoke execute on function public.photos_to_delete() from public, anon, authenticated;
revoke execute on function public.mark_photos_deleted(text[]) from public, anon, authenticated;
revoke execute on function public.admin_confirm_report(uuid) from public, anon, authenticated;
revoke execute on function public.admin_restore_post(uuid) from public, anon, authenticated;

grant execute on function public.recent_post_counts(uuid, text) to service_role;
grant execute on function public.create_post_row(uuid, text, text, text[], float8, float8) to service_role;
grant execute on function public.alert_targets(uuid) to service_role;
grant execute on function public.add_strike(uuid, text) to service_role;
grant execute on function public.posts_due_for_nudge() to service_role;
grant execute on function public.mark_nudge_sent(uuid) to service_role;
grant execute on function public.expire_posts() to service_role;
grant execute on function public.photos_to_delete() to service_role;
grant execute on function public.mark_photos_deleted(text[]) to service_role;
grant execute on function public.admin_confirm_report(uuid) to service_role;
grant execute on function public.admin_restore_post(uuid) to service_role;

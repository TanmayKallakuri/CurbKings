create or replace function public.my_device()
returns table (
  device_id uuid,
  status text,
  banned_until timestamptz,
  notify_enabled boolean,
  radius_m int,
  categories text[],
  strikes int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
begin
  return query select
    d.id,
    case when d.banned_until > now() then 'banned' else 'ok' end,
    d.banned_until,
    d.notify_enabled,
    d.radius_m,
    d.categories,
    d.strikes;
end;
$$;

create or replace function public.update_my_settings(
  p_radius_m int,
  p_categories text[],
  p_notify_enabled boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
begin
  perform private.require_not_banned(d);

  if p_radius_m is null or p_radius_m not in (400, 800, 1200, 1600) then
    raise exception 'invalid_radius';
  end if;

  if p_categories is null or cardinality(p_categories) = 0
    or not p_categories <@ array['furniture','electronics','kitchen',
      'books','clothing','decor','sports','kids','plants','other'] then
    raise exception 'invalid_categories';
  end if;

  if p_notify_enabled is null then
    raise exception 'invalid_notify_enabled';
  end if;

  update public.devices
  set radius_m = p_radius_m,
      categories = p_categories,
      notify_enabled = p_notify_enabled,
      last_seen_at = now()
  where id = d.id;
end;
$$;

create or replace function public.update_my_location(p_lat float8, p_lng float8)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
  pt extensions.geography := private.make_point(p_lat, p_lng);
begin
  perform private.require_not_banned(d);

  update public.devices
  set alert_location = pt,
      alert_location_at = now(),
      last_seen_at = now()
  where id = d.id;
end;
$$;

create or replace function public.nearby_posts(p_lat float8, p_lng float8)
returns table (
  id uuid,
  category text,
  photo_path text,
  display_lat float8,
  display_lng float8,
  distance_m int,
  created_at timestamptz,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
  me extensions.geography := private.make_point(p_lat, p_lng);
begin
  return query
  with snapped as (
    select
      p.id,
      p.category,
      p.photo_path,
      p.created_at,
      p.device_id,
      extensions.st_snaptogrid(p.location::extensions.geometry, 0.001) as display
    from public.posts p
    -- Two checks equal one ST_DWithin at least(p.radius_m, d.radius_m); the first can use the GIST index.
    where p.status = 'live'
      and extensions.st_dwithin(p.location, me, d.radius_m)
      and extensions.st_dwithin(p.location, me, p.radius_m)
      and not exists (
        select 1 from public.not_here_votes v
        where v.post_id = p.id and v.device_id = d.id
      )
  )
  select
    s.id,
    s.category,
    s.photo_path,
    extensions.st_y(s.display),
    extensions.st_x(s.display),
    (round(extensions.st_distance(s.display::extensions.geography, me) / 50) * 50)::int,
    s.created_at,
    s.device_id = d.id
  from snapped s
  order by s.created_at desc
  limit 50;
end;
$$;

create or replace function public.respond_nudge(p_post_id uuid, p_still_there boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
  cfg public.app_config;
  p public.posts;
begin
  perform private.require_not_banned(d);

  if p_still_there is null then
    raise exception 'invalid_answer';
  end if;

  select * into p from public.posts where id = p_post_id for update;
  if not found then
    return 'not_live';
  end if;
  if p.device_id <> d.id then
    return 'not_yours';
  end if;
  if p.status <> 'live' then
    return 'not_live';
  end if;

  if p_still_there then
    select * into cfg from public.app_config where id = 1;
    update public.posts
    set confirmed_at = now(),
        nudge_due_at = now() + make_interval(mins => cfg.nudge_after_minutes),
        nudge_sent_at = null,
        expires_at = least(
          now() + make_interval(mins => cfg.expire_after_minutes),
          p.created_at + make_interval(mins => cfg.max_lifetime_minutes)
        )
    where id = p.id;
    return 'kept';
  end if;

  update public.posts
  set status = 'gone',
      ended_at = now()
  where id = p.id;
  return 'ended';
end;
$$;

create or replace function public.mark_not_here(p_post_id uuid, p_lat float8, p_lng float8)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
  me extensions.geography := private.make_point(p_lat, p_lng);
  p public.posts;
  votes int;
begin
  perform private.require_not_banned(d);

  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'live' then
    return 'not_live';
  end if;
  if p.device_id = d.id then
    return 'own_post';
  end if;
  if exists (
    select 1 from public.not_here_votes v
    where v.post_id = p.id and v.device_id = d.id
  ) then
    return 'already_voted';
  end if;
  if not extensions.st_dwithin(p.location, me, 200) then
    return 'too_far';
  end if;

  insert into public.not_here_votes (post_id, device_id) values (p.id, d.id);

  update public.posts
  set not_here_count = not_here_count + 1
  where id = p.id
  returning not_here_count into votes;

  if votes >= 2 then
    update public.posts
    set status = 'gone',
        ended_at = now()
    where id = p.id;
    return 'removed';
  end if;
  return 'counted';
end;
$$;

create or replace function public.report_post(p_post_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
  p public.posts;
begin
  perform private.require_not_banned(d);

  if p_reason is null or p_reason not in ('unsafe', 'not_free', 'spam', 'other') then
    raise exception 'invalid_reason';
  end if;

  select * into p from public.posts where id = p_post_id for update;
  if not found then
    raise exception 'post_not_found';
  end if;

  if exists (
    select 1 from public.reports r
    where r.post_id = p.id and r.device_id = d.id
  ) then
    return 'already_reported';
  end if;

  insert into public.reports (post_id, device_id, reason) values (p.id, d.id, p_reason);

  update public.posts
  set report_count = report_count + 1,
      status = case when report_count + 1 >= 3 and status = 'live' then 'hidden' else status end
  where id = p.id
  returning * into p;

  if p.status = 'hidden' then
    return 'hidden';
  end if;
  return 'reported';
end;
$$;

create or replace function public.delete_my_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.devices := private.current_device();
begin
  delete from public.devices where id = d.id;
end;
$$;

revoke execute on function public.my_device() from public, anon;
revoke execute on function public.update_my_settings(int, text[], boolean) from public, anon;
revoke execute on function public.update_my_location(float8, float8) from public, anon;
revoke execute on function public.nearby_posts(float8, float8) from public, anon;
revoke execute on function public.respond_nudge(uuid, boolean) from public, anon;
revoke execute on function public.mark_not_here(uuid, float8, float8) from public, anon;
revoke execute on function public.report_post(uuid, text) from public, anon;
revoke execute on function public.delete_my_data() from public, anon;

grant execute on function public.my_device() to authenticated;
grant execute on function public.update_my_settings(int, text[], boolean) to authenticated;
grant execute on function public.update_my_location(float8, float8) to authenticated;
grant execute on function public.nearby_posts(float8, float8) to authenticated;
grant execute on function public.respond_nudge(uuid, boolean) to authenticated;
grant execute on function public.mark_not_here(uuid, float8, float8) to authenticated;
grant execute on function public.report_post(uuid, text) to authenticated;
grant execute on function public.delete_my_data() to authenticated;

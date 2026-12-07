create or replace function private.current_device()
returns public.devices
language plpgsql
stable
set search_path = ''
as $$
declare
  d public.devices;
begin
  select * into d from public.devices where auth_user_id = (select auth.uid());
  if not found then
    raise exception 'device_not_registered';
  end if;
  return d;
end;
$$;

create or replace function private.require_not_banned(device public.devices)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if device.banned_until > now() then
    raise exception 'banned';
  end if;
end;
$$;

create or replace function private.make_point(p_lat float8, p_lng float8)
returns extensions.geography
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_lat is null or p_lng is null
    or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_location';
  end if;
  return extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
end;
$$;

create or replace function private.is_live_photo(path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.posts p
    where p.photo_path = is_live_photo.path and p.status = 'live'
  );
$$;

revoke all on schema private from public;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.is_live_photo(text) to authenticated;

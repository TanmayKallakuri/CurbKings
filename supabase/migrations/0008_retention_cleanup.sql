alter table public.app_config
  add column hidden_photo_retention_minutes int not null default 10080
    check (hidden_photo_retention_minutes > 0);

alter table public.posts add column hidden_at timestamptz;

-- Posts hidden before this column existed get the full grace period from now.
update public.posts set hidden_at = now() where status = 'hidden';

create or replace function private.stamp_post_hidden_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'hidden' then
    new.hidden_at := null;
  elsif tg_op = 'INSERT' then
    new.hidden_at := coalesce(new.hidden_at, now());
  elsif old.status <> 'hidden' then
    new.hidden_at := now();
  end if;
  return new;
end;
$$;

-- A trigger, so every path that hides a post is covered: report_post, add_strike,
-- admin_confirm_report and a status edit made by hand in the table editor.
create trigger posts_stamp_hidden_at
before insert or update of status on public.posts
for each row execute function private.stamp_post_hidden_at();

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
  where p.photo_deleted_at is null
    and (
      (p.status in ('gone', 'expired')
        and p.ended_at <= now() - make_interval(mins => c.photo_retention_minutes))
      or (p.status = 'hidden'
        and p.hidden_at <= now() - make_interval(mins => c.hidden_photo_retention_minutes))
    )
  union
  select o.name
  from storage.objects o
  where o.bucket_id = 'post-photos'
    and o.created_at < now() - interval '24 hours'
    and not exists (select 1 from public.posts p where p.photo_path = o.name);
$$;

create or replace function public.admin_restore_post(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.app_config;
  p public.posts;
begin
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'hidden' then
    return;
  end if;

  if p.photo_deleted_at is not null then
    raise exception 'photo_deleted'
      using hint = 'The photo of this hidden post has been deleted, so the post cannot be restored.';
  end if;

  -- The same cutoff photos_to_delete uses, so a restore cannot race a cron-tick that is
  -- already removing the photo.
  select * into cfg from public.app_config where id = 1;
  if p.hidden_at <= now() - make_interval(mins => cfg.hidden_photo_retention_minutes) then
    raise exception 'restore_window_passed'
      using hint = 'This post has been hidden longer than the restore window and its photo is due for deletion.';
  end if;

  update public.posts
  set status = 'live',
      report_count = 0
  where id = p.id;
  delete from public.reports where post_id = p.id;
end;
$$;

create or replace function public.purge_moderation_events()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  purged int;
begin
  delete from public.moderation_events
  where created_at < now() - interval '90 days';
  get diagnostics purged = row_count;
  return purged;
end;
$$;

revoke execute on function private.stamp_post_hidden_at() from public, anon, authenticated, service_role;
revoke execute on function public.photos_to_delete() from public, anon, authenticated;
revoke execute on function public.admin_restore_post(uuid) from public, anon, authenticated;
revoke execute on function public.purge_moderation_events() from public, anon, authenticated;

grant execute on function public.photos_to_delete() to service_role;
grant execute on function public.admin_restore_post(uuid) to service_role;
grant execute on function public.purge_moderation_events() to service_role;

-- Runs in the database as the migration owner, so it needs no Vault secrets and no Edge Function.
select cron.schedule(
  'curb-purge-moderation-events',
  '23 9 * * *',
  $$select public.purge_moderation_events();$$
);

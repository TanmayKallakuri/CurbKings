create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create schema if not exists private;

create table public.app_config (
  id int primary key default 1 check (id = 1),
  posting_enabled boolean not null default true,
  nudge_after_minutes int not null default 1440,
  expire_after_minutes int not null default 2880,
  max_lifetime_minutes int not null default 10080,
  photo_retention_minutes int not null default 4320
);
insert into public.app_config default values;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  hardware_hash text,
  push_token text,
  app_version text,
  notify_enabled boolean not null default true,
  radius_m int not null default 1200 check (radius_m between 200 and 1600),
  categories text[] not null default array['furniture','electronics','kitchen',
    'books','clothing','decor','sports','kids','plants','other'],
  alert_location extensions.geography(Point, 4326),
  alert_location_at timestamptz,
  strikes int not null default 0,
  banned_until timestamptz,
  devicecheck_pending_ban boolean not null default false,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index devices_alert_location_idx on public.devices using gist (alert_location);
create index devices_hardware_hash_idx on public.devices (hardware_hash);

create table public.device_bans (
  hardware_hash text primary key,
  banned_until timestamptz not null,
  reason text not null,
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  photo_path text not null unique,
  category text not null,
  labels text[] not null default '{}',
  location extensions.geography(Point, 4326) not null,
  radius_m int not null,
  status text not null default 'live'
    check (status in ('live', 'gone', 'expired', 'hidden')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz not null default now(),
  nudge_due_at timestamptz not null,
  nudge_sent_at timestamptz,
  expires_at timestamptz not null,
  ended_at timestamptz,
  not_here_count int not null default 0,
  report_count int not null default 0,
  photo_deleted_at timestamptz
);
create index posts_location_idx on public.posts using gist (location);
create index posts_status_expires_idx on public.posts (status, expires_at);
create index posts_device_created_idx on public.posts (device_id, created_at);

create table public.not_here_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, device_id)
);

create table public.reports (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  reason text not null check (reason in ('unsafe', 'not_free', 'spam', 'other')),
  created_at timestamptz not null default now(),
  unique (post_id, device_id)
);

create table public.notification_log (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  kind text not null check (kind in ('alert', 'nudge')),
  ticket_id text,
  error text,
  sent_at timestamptz not null default now(),
  receipt_checked_at timestamptz
);
create unique index notification_log_one_alert
  on public.notification_log (post_id, device_id) where kind = 'alert';
create index notification_log_device_sent_idx
  on public.notification_log (device_id, kind, sent_at);

create table public.moderation_events (
  id bigint generated always as identity primary key,
  device_id uuid references public.devices(id) on delete set null,
  photo_path text not null,
  decision text not null check (decision in ('allowed', 'unsafe', 'not_an_item')),
  safe_search jsonb,
  labels text[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.app_config enable row level security;
alter table public.devices enable row level security;
alter table public.device_bans enable row level security;
alter table public.posts enable row level security;
alter table public.not_here_votes enable row level security;
alter table public.reports enable row level security;
alter table public.notification_log enable row level security;
alter table public.moderation_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

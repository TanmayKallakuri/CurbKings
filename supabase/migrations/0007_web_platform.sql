alter table public.devices drop constraint devices_platform_check;
alter table public.devices add constraint devices_platform_check
  check (platform in ('ios', 'android', 'web'));

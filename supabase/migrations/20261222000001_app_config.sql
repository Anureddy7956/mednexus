-- P0 (MASTER-BUILD-PLAN §4): one row that tells the app which APK is the latest.
-- Read by anyone (the app checks it before sign-in); written only by the release workflow
-- with the service role key, so there is no insert/update policy.
-- down: drop table public.app_config;

create table if not exists public.app_config (
  id int primary key default 1 check (id = 1),
  latest_version_code int not null default 0,
  latest_apk_url text,
  min_version_code int not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.app_config enable row level security;

drop policy if exists "app_config is readable by everyone" on public.app_config;
create policy "app_config is readable by everyone"
  on public.app_config for select
  to anon, authenticated
  using (true);

revoke all on public.app_config from anon, authenticated;
grant select on public.app_config to anon, authenticated;
grant all on public.app_config to service_role;

insert into public.app_config (id) values (1) on conflict (id) do nothing;

-- GEAR Up: DownShift: Supabase schema
-- Run this whole file once in Supabase: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again (uses IF NOT EXISTS / CREATE OR REPLACE).
--
-- SECURITY MODEL: every table has Row Level Security ON and NO policies, and all
-- privileges are revoked from the public "anon" and "authenticated" roles.
-- Only your Vercel serverless functions can touch the data, using the SERVICE ROLE
-- key (server-side env var only, never in browser code, never prefixed VITE_).

-- ============================================================
-- 1. seed_log : one row for every NEW seed generated
-- ============================================================
create table if not exists public.seed_log (
  id          bigint generated always as identity primary key,
  seed        text        not null check (char_length(seed) between 1 and 64),
  ip_v4       inet        check (ip_v4 is null or family(ip_v4) = 4),
  created_at  timestamptz not null default now()
);
create index if not exists seed_log_created_at_idx on public.seed_log (created_at desc);
create index if not exists seed_log_ip_idx         on public.seed_log (ip_v4);

-- ============================================================
-- 2. heartbeat : one row per browser/client, updated about every 30 s while playing
--    Active = last_seen within the active window (default 2 minutes).
-- ============================================================
create table if not exists public.heartbeat (
  client_id   uuid        primary key,          -- random id the game keeps in localStorage
  ip_v4       inet        check (ip_v4 is null or family(ip_v4) = 4),
  seed        text        check (seed is null or char_length(seed) <= 64),
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);
create index if not exists heartbeat_last_seen_idx on public.heartbeat (last_seen desc);
create index if not exists heartbeat_ip_idx        on public.heartbeat (ip_v4);

-- ============================================================
-- 3. banned_ips : ban an IPv4 for 1 week or permanently
--    expires_at NULL = permanent. lifted_at set = unbanned early.
-- ============================================================
create table if not exists public.banned_ips (
  id          bigint generated always as identity primary key,
  ip_v4       inet        not null check (family(ip_v4) = 4),
  reason      text        check (reason is null or char_length(reason) <= 200),
  banned_at   timestamptz not null default now(),
  expires_at  timestamptz,                       -- NULL = permanent
  lifted_at   timestamptz                        -- set when manually unbanned
);
-- at most one "open" (not lifted) ban row per IP
create unique index if not exists banned_ips_one_open_ban
  on public.banned_ips (ip_v4) where lifted_at is null;

-- ============================================================
-- 4. rate_limits : shared counters (serverless functions have no memory between calls)
-- ============================================================
create table if not exists public.rate_limits (
  key           text        primary key,         -- e.g. 'login:1.2.3.4', 'seed:1.2.3.4'
  window_start  timestamptz not null default now(),
  hits          int         not null default 0
);

-- ============================================================
-- 5. feedback : player feedback and bug reports (identified by IPv4)
--    Tags and status are managed by the developer from /dev.
-- ============================================================
create table if not exists public.feedback (
  id          bigint generated always as identity primary key,
  kind        text        not null check (kind in ('feedback', 'bug', 'idea')),
  message     text        not null check (char_length(message) between 1 and 1000),
  ip_v4       inet        check (ip_v4 is null or family(ip_v4) = 4),
  client_id   uuid,
  vehicle_id  text        check (vehicle_id is null or char_length(vehicle_id) <= 64),
  map_code    text        check (map_code is null or char_length(map_code) <= 128),
  tags        text[]      not null default '{}'::text[],
  status      text        not null default 'open' check (status in ('open', 'reviewed', 'resolved')),
  created_at  timestamptz not null default now()
);
create index if not exists feedback_created_at_idx on public.feedback (created_at desc);
create index if not exists feedback_ip_idx         on public.feedback (ip_v4);
create index if not exists feedback_tags_idx       on public.feedback using gin (tags);

-- ============================================================
-- 6. notifications : developer-pushed in-game & APK announcements
-- ============================================================
create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  title       text        not null check (char_length(title) between 1 and 80),
  message     text        not null check (char_length(message) between 1 and 400),
  level       text        not null default 'info' check (level in ('info', 'update', 'warning', 'alert')),
  cta_label   text        check (cta_label is null or char_length(cta_label) <= 32),
  cta_url     text        check (cta_url is null or char_length(cta_url) <= 300),
  active      boolean     not null default true,
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_active_idx on public.notifications (active, created_at desc);

-- ============================================================
-- Convenience view: bans that are in force right now
-- ============================================================
create or replace view public.active_bans
with (security_invoker = true) as
select id, ip_v4, reason, banned_at, expires_at,
       (expires_at is null) as permanent
from public.banned_ips
where lifted_at is null
  and (expires_at is null or expires_at > now());

-- ============================================================
-- Functions
-- ============================================================

-- Heartbeat upsert. Keeps the latest seed if the new call has none.
create or replace function public.record_heartbeat(p_client_id uuid, p_ip inet, p_seed text default null)
returns void
language sql
set search_path = public
as $$
  insert into public.heartbeat (client_id, ip_v4, seed)
  values (p_client_id, p_ip, p_seed)
  on conflict (client_id) do update
    set ip_v4     = excluded.ip_v4,
        seed      = coalesce(excluded.seed, public.heartbeat.seed),
        last_seen = now();
$$;

-- Is this IP banned right now?
create or replace function public.is_ip_banned(p_ip inet)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1 from public.banned_ips
    where ip_v4 = p_ip
      and lifted_at is null
      and (expires_at is null or expires_at > now())
  );
$$;

-- Ban an IP. p_duration must be '1_week' or 'permanent'. Re-banning updates the open ban.
create or replace function public.ban_ip(p_ip inet, p_duration text, p_reason text default null)
returns public.banned_ips
language plpgsql
set search_path = public
as $$
declare
  v_expires timestamptz;
  v_row     public.banned_ips;
begin
  if family(p_ip) <> 4 then
    raise exception 'only IPv4 addresses can be banned';
  end if;
  if p_duration = '1_week' then
    v_expires := now() + interval '7 days';
  elsif p_duration = 'permanent' then
    v_expires := null;
  else
    raise exception 'duration must be 1_week or permanent';
  end if;

  insert into public.banned_ips (ip_v4, reason, expires_at)
  values (p_ip, p_reason, v_expires)
  on conflict (ip_v4) where lifted_at is null
  do update set reason     = excluded.reason,
                banned_at  = now(),
                expires_at = excluded.expires_at
  returning * into v_row;

  return v_row;
end;
$$;

-- Unban early (keeps the row for history).
create or replace function public.unban_ip(p_ip inet)
returns int
language plpgsql
set search_path = public
as $$
declare v_count int;
begin
  update public.banned_ips set lifted_at = now()
  where ip_v4 = p_ip and lifted_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Atomic rate limiter. Returns TRUE if the call is allowed, FALSE if over the limit.
create or replace function public.hit_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql
set search_path = public
as $$
declare v_hits int;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds)
                            then now() else r.window_start end,
        hits         = case when r.window_start < now() - make_interval(secs => p_window_seconds)
                            then 1 else r.hits + 1 end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

-- Read-only preflight for login; failures are counted separately with hit_rate_limit.
create or replace function public.check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce((
    select r.window_start < now() - make_interval(secs => p_window_seconds)
        or r.hits < p_limit
    from public.rate_limits as r
    where r.key = p_key
  ), true);
$$;

-- Housekeeping: drop stale rate-limit rows. Call now and then (or schedule with pg_cron).
create or replace function public.purge_rate_limits()
returns void
language sql
set search_path = public
as $$
  delete from public.rate_limits where window_start < now() - interval '1 day';
$$;

-- Dashboard numbers for /dev in one call.
create or replace function public.dev_stats(p_active_window interval default interval '2 minutes')
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'total_users',          (select count(*) from public.heartbeat),
    'active_users',         (select count(*) from public.heartbeat where last_seen >= now() - p_active_window),
    'inactive_users',       (select count(*) from public.heartbeat where last_seen <  now() - p_active_window),
    'total_seeds',          (select count(*) from public.seed_log),
    'seeds_24h',            (select count(*) from public.seed_log where created_at >= now() - interval '24 hours'),
    'unknown_ip_seeds',     (select count(*) from public.seed_log where ip_v4 is null),
    'active_bans',          (select count(*) from public.active_bans),
    'open_feedback',        (select count(*) from public.feedback where status = 'open'),
    'active_window_seconds',(select extract(epoch from p_active_window)::int)
  );
$$;

-- ============================================================
-- Lock everything down (RLS on, no policies, no public privileges)
-- ============================================================
alter table public.seed_log     enable row level security;
alter table public.heartbeat    enable row level security;
alter table public.banned_ips   enable row level security;
alter table public.rate_limits  enable row level security;
alter table public.feedback     enable row level security;
alter table public.notifications enable row level security;

revoke all on table public.seed_log, public.heartbeat, public.banned_ips,
                    public.rate_limits, public.feedback, public.notifications, public.active_bans
  from public, anon, authenticated;
grant all on table public.seed_log, public.heartbeat, public.banned_ips,
                   public.rate_limits, public.feedback, public.notifications, public.active_bans
  to service_role;

revoke all on function
  public.record_heartbeat(uuid, inet, text),
  public.is_ip_banned(inet),
  public.ban_ip(inet, text, text),
  public.unban_ip(inet),
  public.hit_rate_limit(text, int, int),
  public.check_rate_limit(text, int, int),
  public.purge_rate_limits(),
  public.dev_stats(interval)
  from public, anon, authenticated;
grant execute on function
  public.record_heartbeat(uuid, inet, text),
  public.is_ip_banned(inet),
  public.ban_ip(inet, text, text),
  public.unban_ip(inet),
  public.hit_rate_limit(text, int, int),
  public.check_rate_limit(text, int, int),
  public.purge_rate_limits(),
  public.dev_stats(interval)
  to service_role;

-- ============================================================
-- Handy manual queries (run in the SQL editor when you want)
-- ============================================================
-- select * from public.dev_stats();
-- select * from public.seed_log order by created_at desc limit 50;
-- select * from public.ban_ip('1.2.3.4', '1_week', 'cheating');
-- select * from public.ban_ip('1.2.3.4', 'permanent', 'abuse');
-- select public.unban_ip('1.2.3.4');
-- select * from public.active_bans;
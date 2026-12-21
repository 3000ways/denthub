-- 0038: durable throttle counters (QA F17 admin login, F16 submissions).
-- Rows hold a scope ('admin_login', 'submit'), a salted hash of the client IP
-- and a timestamp — never the raw address. Service-role only (RLS on, no
-- policies). Old rows are pruned opportunistically by the daily scoring cron.
create table if not exists public.rate_limit_hits (
  id       bigint generated always as identity primary key,
  scope    text        not null,
  key_hash text        not null,
  hit_at   timestamptz not null default now()
);
create index if not exists rate_limit_hits_lookup_idx on public.rate_limit_hits (scope, key_hash, hit_at desc);
alter table public.rate_limit_hits enable row level security;
revoke all on public.rate_limit_hits from anon, authenticated;

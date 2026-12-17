-- 0037: let the daily tagging cron log its runs.
-- tagging_runs.trigger was limited to 'backfill' (admin button) and 'harvest'
-- (the harvest cron's bonus pass). The dedicated /api/cron/tag-episodes job
-- (migration 0035 / PR #123) logs trigger = 'cron' and every insert was refused
-- with a CHECK violation, so the admin Freshness card could not see it run.
alter table public.tagging_runs drop constraint if exists tagging_runs_trigger_check;
alter table public.tagging_runs add constraint tagging_runs_trigger_check
  check (trigger = any (array['backfill'::text, 'harvest'::text, 'cron'::text]));

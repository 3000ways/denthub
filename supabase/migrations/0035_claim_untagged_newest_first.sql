-- 0035: tag the NEWEST untagged episodes first.
--
-- QA finding F3 (2026-12-15): tagging stalled on 5 Oct because the daily harvest
-- only tagged when it had spare time (rarely, with 175 shows), and the claim
-- function handed out the OLDEST untagged rows first (order by id). Every
-- specialty surface therefore showed episodes ten weeks old. A dedicated cron
-- (/api/cron/tag-episodes) now runs daily, and this claim order makes sure the
-- episodes people see first (the newest) are tagged first; the backlog of old
-- episodes is still worked through afterwards.
create or replace function public.claim_untagged_episodes(p_batch_size int)
returns setof public.episodes
language plpgsql
as $$
begin
  return query
    update public.episodes
    set quiz_tag_claimed_at = now()
    where id in (
      select id from public.episodes
      where quiz_tagged_at is null
        and (quiz_tag_claimed_at is null or quiz_tag_claimed_at < now() - interval '5 minutes')
      order by published_at desc nulls last, id desc
      limit p_batch_size
      for update skip locked
    )
    returning *;
end;
$$;

-- The claim query filters on quiz_tagged_at is null and sorts by published_at.
create index if not exists episodes_untagged_published_idx
  on public.episodes (published_at desc nulls last, id desc)
  where quiz_tagged_at is null;

-- Ranked episode search + per-show specialty summary (2026-12).
--
-- Why: the old search matched the right episodes but sorted them newest-first,
-- so a niche query showed the 20 most recent *mentions*, not the 20 best
-- matches; and the "I'm a…" pick hard-filtered results to episodes the AI had
-- tagged with that specialty (only ~460 of 40k carried "Endodontics").
--
-- No table changes on purpose: adding stored search columns to `episodes`
-- rewrites all 40k rows under a table lock (tried, cancelled: it blocked the
-- live site). Everything here reuses the existing `fts` column + GIN index.
--
-- 1. search_episodes(): relevance-ranked search with optional synonym queries
--    and a specialty *boost* (never a filter). Two stages so it stays fast:
--      stage 1 (every match, cheap): relevance from the stored `fts` vector,
--        + title hit, + visitor's own words, + specialty pick, + freshness;
--      stage 2 (top 200 only): + exact word form found in title/description,
--        so "retreatment" ranks real retreatment episodes above the business
--        "retreat" episodes that English stemming also matches. Reading the
--        full descriptions is the expensive part, hence only for 200 rows.
-- 2. show_specialty_share (materialized): for every show, how many of its tagged episodes
--    carry each clinical-specialty tag. Lets the home page recognise a show as
--    "an orthodontics show" from its own episodes, even when its resource has
--    no Specialty label (e.g. OrthoPreneurs), and lets the tagger hand a
--    dedicated show's specialty down to its episodes.

create or replace function public.search_episodes(
  p_q text,
  p_alts text[] default '{}',
  p_tag text default null,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id bigint,
  show_resource_id text,
  show_name text,
  title text,
  description text,
  published_at timestamptz,
  link text,
  audio_url text,
  image text,
  duration_seconds int,
  tag_match boolean,
  score real
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  q_main  tsquery := websearch_to_tsquery('english', coalesce(p_q, ''));
  q_any   tsquery;
  alt     text;
  t       tsquery;
  -- the visitor's plain words (letters/digits only), for the exact-form bonus
  words   text[] := array(
    select w from regexp_split_to_table(lower(coalesce(p_q, '')), '[^a-z0-9]+') as w
    where length(w) >= 3 and w not in ('and', 'the', 'for', 'with', 'not')
  );
begin
  q_any := q_main;
  foreach alt in array coalesce(p_alts, '{}'::text[]) loop
    t := websearch_to_tsquery('english', alt);
    if numnode(t) > 0 then
      q_any := case when numnode(q_any) > 0 then q_any || t else t end;
    end if;
  end loop;
  if numnode(q_any) = 0 then
    return; -- only stop-words: nothing meaningful to search for
  end if;

  return query
    with stage1 as (
      select
        e.id,
        (p_tag is not null and p_tag = any(coalesce(e.quiz_tags, '{}'))) as tag_hit,
        (
          ts_rank_cd(e.fts, q_any, 32)                               -- 0..1 relevance
          + case when to_tsvector('english', coalesce(e.title, '')) @@ q_any then 0.40 else 0 end
          + case when numnode(q_main) > 0 and e.fts @@ q_main then 0.15 else 0 end
          + case when p_tag is not null and p_tag = any(coalesce(e.quiz_tags, '{}')) then 0.35 else 0 end
          + 0.10 * exp(-greatest(0, extract(epoch from (now() - coalesce(e.published_at, now() - interval '10 years'))) / 86400.0) / 365.0)
        ) as s1
      from public.episodes e
      where e.fts @@ q_any
      order by s1 desc, e.published_at desc nulls last
      limit 200
    )
    select
      e.id, e.show_resource_id, e.show_name, e.title, e.description,
      e.published_at, e.link, e.audio_url, e.image, e.duration_seconds,
      s.tag_hit,
      (
        s.s1
        + case
            when cardinality(words) > 0 and (
              select bool_and(lower(coalesce(e.title, '') || ' ' || coalesce(e.description, '')) ~ ('\m' || w))
              from unnest(words) as w
            ) then 0.20 else 0
          end
      )::real as score
    from stage1 s
    join public.episodes e on e.id = s.id
    order by score desc, e.published_at desc nulls last
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

grant execute on function public.search_episodes(text, text[], text, int, int) to anon, authenticated;

-- How much of each show's (AI-tagged) back-catalog is about each clinical
-- specialty. Only rows with at least one tagged episode are returned.
--
-- A MATERIALIZED view: computing it scans the whole archive (~2.5 s), which
-- the anon role's statement timeout cuts off. It changes only when episodes
-- are tagged, so it is refreshed by refresh_show_specialty_share() from the
-- daily harvest cron and at the end of an admin tagging backfill.
drop view if exists public.show_specialty_share;
create materialized view public.show_specialty_share as
select
  e.show_resource_id,
  s.tag,
  count(*) filter (where s.tag = any(coalesce(e.quiz_tags, '{}')))::int as tagged,
  count(*)::int as total
from public.episodes e
cross join unnest(array[
  'Endodontics', 'Orthodontics', 'Periodontics', 'Oral surgery',
  'Prosthodontics', 'Pediatric', 'General practice', 'Dental Hygiene'
]) as s(tag)
where e.show_resource_id is not null
  and e.quiz_tagged_at is not null
group by e.show_resource_id, s.tag
having count(*) filter (where s.tag = any(coalesce(e.quiz_tags, '{}'))) > 0;

create unique index if not exists show_specialty_share_pk
  on public.show_specialty_share (show_resource_id, tag);

grant select on public.show_specialty_share to anon, authenticated;

-- Service-role only (cron / admin backfill). CONCURRENTLY: readers are never
-- blocked while it rebuilds.
create or replace function public.refresh_show_specialty_share()
returns void
language sql
security definer
set search_path = public
as $$
  refresh materialized view concurrently public.show_specialty_share;
$$;

revoke execute on function public.refresh_show_specialty_share() from public, anon, authenticated;
grant execute on function public.refresh_show_specialty_share() to service_role;

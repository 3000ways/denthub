-- show_specialty_share: count episodes that HAVE been tagged at least once
-- (quiz_tags is not null), not ones whose quiz_tagged_at is set.
--
-- Why: a full re-tag (2026-12, after the tagger improved in 0041) resets
-- quiz_tagged_at to NULL on every episode so the backfill reclaims them, but
-- leaves the old quiz_tags in place until each new answer lands. With the old
-- filter, a refresh during the re-tag (the daily crons refresh it) would see
-- only the few re-tagged episodes, and the home page's "this is another
-- specialty's show" check would stop working for a few hours.
-- Never-tagged episodes have quiz_tags NULL; tagged-with-nothing is '{}'.

drop materialized view if exists public.show_specialty_share;
create materialized view public.show_specialty_share as
select
  e.show_resource_id,
  s.tag,
  count(*) filter (where s.tag = any(e.quiz_tags))::int as tagged,
  count(*)::int as total
from public.episodes e
cross join unnest(array[
  'Endodontics', 'Orthodontics', 'Periodontics', 'Oral surgery',
  'Prosthodontics', 'Pediatric', 'General practice', 'Dental Hygiene'
]) as s(tag)
where e.show_resource_id is not null
  and e.quiz_tags is not null
group by e.show_resource_id, s.tag
having count(*) filter (where s.tag = any(e.quiz_tags)) > 0;

create unique index if not exists show_specialty_share_pk
  on public.show_specialty_share (show_resource_id, tag);

grant select on public.show_specialty_share to anon, authenticated;

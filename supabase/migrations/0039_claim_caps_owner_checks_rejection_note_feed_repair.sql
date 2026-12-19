-- 0039: small guard rails from the 2026-12 QA Minor list.
--
-- O03/X13  One claim per user per UTC day (one account could file a pending
--          claim on every listing, each emailing Andrei); contact_email must
--          look like an email; comments capped at 20 per user per day.
-- O11      Owner logo must be an https URL.
-- O14      Rejected claims can carry a short note the owner sees on /my-resources.
-- D15      reviewed_by survives the reviewer's account deletion (set null).
-- O15      harvest_state remembers feed-repair attempts so the self-heal does
--          not retry the same show every run and the admin can see it.

-- resource_claims
alter table public.resource_claims
  add column if not exists claimed_on date generated always as ((created_at at time zone 'utc')::date) stored,
  add column if not exists rejection_note text;
create unique index if not exists resource_claims_one_per_user_per_day
  on public.resource_claims (user_id, claimed_on);
alter table public.resource_claims drop constraint if exists resource_claims_contact_email_chk;
alter table public.resource_claims add constraint resource_claims_contact_email_chk
  check (contact_email ~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$') not valid;
alter table public.resource_claims drop constraint if exists resource_claims_reviewed_by_fkey;
alter table public.resource_claims add constraint resource_claims_reviewed_by_fkey
  foreign key (reviewed_by) references auth.users(id) on delete set null;

-- comments: 20 per user per rolling day
drop policy if exists "Users can comment" on public.comments;
create policy "Users can comment" on public.comments for insert
  with check (
    auth.uid() = user_id
    and (select count(*) from public.comments c where c.user_id = auth.uid() and c.created_at > now() - interval '1 day') < 20
  );

-- owner logo
alter table public.resource_owner_content drop constraint if exists resource_owner_content_logo_https_chk;
alter table public.resource_owner_content add constraint resource_owner_content_logo_https_chk
  check (logo_url is null or logo_url = '' or logo_url ~* '^https://') not valid;

-- feed repair memory
alter table public.harvest_state
  add column if not exists feed_repair_at timestamptz,
  add column if not exists feed_repair_result text;

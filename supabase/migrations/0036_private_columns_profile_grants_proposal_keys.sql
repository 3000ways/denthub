-- 0036: three database-rule fixes from the 2026-12 pre-launch QA (docs/qa-findings.md).
--
-- F12 — the "private" resource columns were public. Migration 0021 revoked
--   SELECT on submitter_email / editor_notes / voice_note from anon and
--   authenticated, but both roles kept table-level SELECT on resources, and in
--   Postgres a column REVOKE does not subtract from a table GRANT, so it did
--   nothing. The columns move to resources_private (RLS on, no policies: only
--   the service role can read or write it). lib/resources-db-admin.js joins it
--   back in transparently for admin code.
-- F13 — any signed-in user could set profiles.npi_verified (the "Verified"
--   badge) or any other column on their own row. UPDATE is now granted only on
--   the self-editable columns.
-- F15 — an approved owner could put ANY resource field (scores, Status, Voice
--   Status…) into an edit proposal's `changes`, and one admin click would apply
--   it. A CHECK limits the keys to the six factual fields.
-- Also: anon/authenticated held INSERT/UPDATE/DELETE/TRUNCATE grants on
--   resources and profiles (Supabase defaults; only RLS stood in the way).
--   Revoked as defence in depth. handle_new_user() is SECURITY DEFINER, so
--   sign-up still creates the profile row.

-- ── F12 ─────────────────────────────────────────────────────────────────────
create table if not exists public.resources_private (
  resource_id     text primary key references public.resources(id) on delete cascade,
  submitter_email text,
  editor_notes    text,
  voice_note      text,
  updated_at      timestamptz not null default now()
);
alter table public.resources_private enable row level security;
revoke all on public.resources_private from anon, authenticated;

insert into public.resources_private (resource_id, submitter_email, editor_notes, voice_note)
  select id, submitter_email, editor_notes, voice_note
  from public.resources
  where coalesce(submitter_email, editor_notes, voice_note) is not null
on conflict (resource_id) do nothing;

alter table public.resources
  drop column if exists submitter_email,
  drop column if exists editor_notes,
  drop column if exists voice_note;

revoke insert, update, delete, truncate, references, trigger on public.resources from anon, authenticated;

-- ── F13 ─────────────────────────────────────────────────────────────────────
revoke insert, update, delete, truncate, references, trigger on public.profiles from anon, authenticated;
grant update (full_name, avatar_url, specialty, role, province_state, npi_number,
              career_stage, focus_areas, interests, onboarding_completed_at)
  on public.profiles to authenticated;
-- npi_verified and email can now only be set server-side (service role).

-- ── F15 ─────────────────────────────────────────────────────────────────────
create or replace function public.proposal_keys_allowed(changes jsonb)
returns boolean
language sql
immutable
as $$
  select coalesce(
    bool_and(k in ('Name', 'URL', 'Description', 'Image URL', 'Host or Author', 'RSS Feed URL')),
    true)
  from jsonb_object_keys(coalesce(changes, '{}'::jsonb)) k
$$;

alter table public.resource_edit_proposals
  drop constraint if exists resource_edit_proposals_keys_chk;
alter table public.resource_edit_proposals
  add constraint resource_edit_proposals_keys_chk
  check (public.proposal_keys_allowed(changes) and pg_column_size(changes) < 20000);

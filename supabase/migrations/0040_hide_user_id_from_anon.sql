-- 0040: anonymous visitors no longer see user_id on the community tables (QA X14).
--
-- votes, comments, comment_upvotes, pins and resource_owner_content are
-- public-read by design, but the user_id column let anyone link one person's
-- votes, comments, pins and owned shows through a stable key. The anon role now
-- gets SELECT on every column except user_id; the authenticated role keeps full
-- SELECT (a signed-in dentist needs user_id to see which comment or pin is their
-- own). PostgREST refuses `select=*` for a role with column-level grants, so the
-- anonymous code paths name their columns explicitly (components/Community.js,
-- components/Pinboard.js, lib/votes-context.js). Apply together with that code.
do $$
declare t text; cols text;
begin
  foreach t in array array['votes', 'comments', 'comment_upvotes', 'pins', 'resource_owner_content'] loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
      from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name <> 'user_id';
    execute format('revoke select on public.%I from anon', t);
    execute format('grant select (%s) on public.%I to anon', cols, t);
  end loop;
end $$;

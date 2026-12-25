# QA findings — pre-launch hardening, pass 1 (2026-12-15)

**Status: proposed fixes only. Nothing in the code or database was changed.** Merges three
reports run on 2026-12-15 against the live site and live Supabase project: an anonymous browser
sweep, a signed-in sweep (throwaway dentist/owner account) and a code/database review. Workflows and
severity definitions: `docs/qa-workflows.md` (**Blocker** = cannot finish, or data/trust at risk;
**Major** = finishes with confusion or a wrong result; **Minor** = polish). Effort: **S** = under
half a day, **M** = one to two days, **L** = several days. Every item cites its workflow IDs.

## 1. Summary

- **Tested:** the "100 workflows" list (110 rows): 59 anonymous automated checks (V, L, O01, S, X;
  desktop 1280 px and phone 390 px), 27 signed-in automated checks (D, O; as the QA account), 23
  code/database reviews (C). Eight rows were checked two ways (L07, D15, O03, O09, O14, S02, S03,
  X17): 109 checks over 101 rows. The 9 manual-only rows are in section 5.
- **Results:** anonymous 36 pass / 17 partial / 4 fail / 2 not testable; signed-in 19 / 4 / 2 / 2;
  code 7 / 10 / 6 / 0. Combined **62 pass, 31 partial, 12 fail, 4 not testable** (Turnstile cannot
  be automated; no real submission was made). Consolidated: **1 Blocker, 21 Major (F1–F22), ~40 Minor.**
- **Verdict:** not ready to promote yet, but close. Fix first: anyone can add fake episodes to a real
  show (F1); the home page is 60.9 MB on a phone with a 13 s first screen on slow 4G (F2); every
  specialty/tag surface has shown episodes at least eleven weeks old since tagging stalled on 28 Sep
  (F3); the player has no close button and no message when audio fails (F4, F5). The database-rule
  fixes F12, F13 and F15 are cheap migrations and belong in the same batch. Everything else held up:
  play, search, specialty pick, follow, pin, claim, edit proposals, scoring cron and account deletion
  work end to end; 40/40 random resource and 40/40 random episode pages were healthy; row-level
  security is on for all 28 tables; no secret appears in any browser bundle.

## 2. Fix first (before promoting) — Blocker and Major

Ordered by severity, then by how many people each touches: public surfaces every visitor uses,
then trust/security rules, then signed-in dentists, then resource owners.

### F1 — Anyone can add a fake episode to a real show (Blocker)
- **Workflows:** X13.
- **Today:** `POST /api/upsert-episode` (`pages/api/upsert-episode.js:8-39`) has no sign-in, no
  Turnstile, no rate limit and no validation beyond "three fields present". A POST with a real
  `show_resource_id`, any `audio_url` and any title lands in the public `episodes` table and appears
  in that show's All Episodes list, search, home carousels, `sitemap-episodes.xml` and its own
  `/episode/[id]` page. Legitimate callers: `components/EpisodeCard.js`, `SpotlightCard.js`,
  `BookmarkFeed.js`, `pages/index.js`.
- **Why it matters:** someone could put their own audio under a respected podcast's name on our site.
- **Proposed fix (M):** verify against the show's own feed — look up the resource (Published,
  Podcast, has a feed), fetch the feed once, accept the POST only if an item with that `guid` (or the
  same `audio_url`) exists, and upsert the *feed's* values, not the client's. Simpler: delete the
  route (the archive is harvested daily and the resource page already runs refresh-on-view; the four
  callers can call `/api/refresh-show?id=` and look the episode up by guid). Add a per-IP daily cap.
  **Decision:** harden or delete (section 6).

### F2 — The home page weighs 60.9 MB on a phone (Major)
- **Workflows:** X05 (home fails; resource and episode pages pass), V01.
- **Today:** Lighthouse mobile, home: performance 49, LCP 13.3 s, TBT 820 ms. Carousel and Index
  tiles hot-link original 3000×3000 cover art from Libsyn/rss.com (single images of 9.7, 6.2, 3.2 MB)
  and `public/wide-logo.png` is 840 KB; a throttled load never finished in 90 s. Resource page 86,
  episode page 95; CLS 0 everywhere, so this is bandwidth, not layout.
- **Why it matters:** social traffic arrives on phones; a 13-second first screen is a bounce.
- **Proposed fix (M):** serve carousel/featured/Index artwork through a resizing proxy (Next `<Image>`
  with `remotePatterns`, or `/api/img?url=&w=160` using `sharp` with a long CDN cache) in
  `components/SpotlightCard.js`, `FeaturedEpisodeCard.js`, `TopIndex.js`; keep `loading="lazy"` on
  off-screen tiles; export `wide-logo.png` at ~360×90 (<40 KB) or SVG. Target ≥ 70 / LCP < 3 s.

### F3 — Episode tagging has stalled since 28 Sep, so every specialty surface is stale (Major)
- **Workflows:** V04, V07, V11, V20.
- **Today:** the newest episode with any `quiz_tags` is from 28 Sep 2026; December episodes have
  `quiz_tags = null`, so Discover carousels, `/browse?tag=`, the "I'm a…" scoped search and the
  specialty-scoped commute filter and featured episode show episodes at least 11 weeks old. Cause:
  `pages/api/cron/harvest-episodes.js` calls `tagUntaggedEpisodes` only when the harvest used under
  45 s of its 60 s budget; with 175 podcasts it routinely does not, and the admin backfill is manual.
- **Why it matters:** the specialty picker is the redesign's centrepiece and points at old content.
- **Proposed fix (S–M):** a cron hit of its own (`/api/cron/tag-episodes`, or a 20 s box inside
  `/api/cron/scoring`); `claim_untagged_episodes` claims **newest first**; show "newest tagged episode
  date" in the admin Scoring/status panel.

### F4 — A dead audio URL leaves the player silent, with no message (Major)
- **Workflows:** L07 (browser sweep and code review).
- **Today:** `lib/player-context.js:43-50` registers only `timeupdate/durationchange/play/pause/ended`
  (no `error`, `stalled`, `waiting`) and `audio.play().catch(() => {})` (`:212`, `:111`) swallows
  failures; with the MP3 failing (`audio.error = 4`) the bar sits at 0:00 forever. The reports differ
  on the icon (the sweep saw Pause, as if playing; the code review expected Play) but agree there is
  no message or loading state anywhere in `components/PlayerBar.js`.
- **Why it matters:** podcast hosts move files; the listener concludes the site is broken.
- **Proposed fix (S):** add `error/stalled/waiting/canplay` listeners driving a `status`
  (`loading | playing | paused | error`) exposed from `usePlayer()`; in `PlayerBar.js` a spinner while
  loading and an amber line "This episode's audio didn't load — open on the show's site ↗"
  (`currentEpisode.link`) with retry/close. Optional: auto-file a `broken` report via the service role.

### F5 — The player cannot be closed (Major)
- **Workflows:** L04.
- **Today / why:** the bar has Back 15 / Pause / Forward 15 / speed / Save / AI-voice vote / Share /
  Mark as listened — no close. Once something plays it covers the bottom of every page until reload.
- **Proposed fix (S):** add `stop()` to `lib/player-context.js` (pause, clear `currentEpisode`,
  release `audio.src`) and a `✕` with `aria-label="Close player"` in both `PlayerBar.js` layouts.

### F6 — `/browse` and the home carousels cannot open an episode page (Major)
- **Workflows:** V20.
- **Today / why:** `lib/home-feed.js` (`SELECT` and `mapEpisodeToItem`) omit the episode `id`, so
  `SpotlightCard` has no `/episode/<id>` link; on `/browse?tag=Marketing` there were 0 episode-page
  links before and after "Load more". Browsing a tag gives no route to Save / Pin / Share / Report.
- **Proposed fix (S):** add `id` to the `SELECT` and `episodeId: ep.id` to `mapEpisodeToItem`;
  in `components/SpotlightCard.js` wrap the title in `<Link href={/episode/${item.episodeId}}>`
  when present (keep the body link to the show).

### F7 — A database hiccup turns good pages into 404s that Google can see (Major)
- **Workflows:** X11.
- **Today:** `pages/resource/[id].js:47-54,136-137` and `pages/episode/[id].js:85-93,122-123` turn
  *any* `getStaticProps` error (Supabase 5xx, timeout) into `notFound: true, revalidate: 60`, so ISR
  replaces a good cached page with a 404; `pages/index.js:593-606` returns an empty ranking the same
  way. Client-side fetches and the harvester degrade well.
- **Why it matters:** a few minutes of Supabase trouble during a Google crawl de-indexes pages.
- **Proposed fix (S):** return `notFound` only for a genuine "no row" and **re-throw** other errors
  (Next.js then keeps serving the last good HTML); add a 10–15 s `AbortSignal.timeout` to those calls.

### F8 — `/saved` and `/profile` silently bounce signed-out visitors home (Major)
- **Workflows:** V21 (also observed in D14).
- **Today / why:** `pages/saved.js:63` and `pages/profile.js:91` do `router.replace('/')` with no
  message, so a shared or bookmarked link lands on the home hero and the visitor does not know why.
  `/my-listening` does it right ("Sign in to track your listening").
- **Proposed fix (S):** render the same inline sign-in prompt (or open the sign-in modal with
  `returnPath`) in `saved.js`, `profile.js` and `my-resources.js` instead of redirecting.

### F9 — The Submit, Report and sign-in modals do not move or trap keyboard focus (Major, accessibility)
- **Workflows:** X07.
- **Today / why:** opening Submit from the keyboard leaves focus on the nav button; all 8 Tab presses
  went to elements behind the overlay, so a keyboard or screen-reader user cannot fill the form. Esc
  does close it. `ReportButton.js` and `AuthModal.js` share the pattern (the rest of the keyboard
  path passed: focus visible on 12/12 stops).
- **Proposed fix (S):** a small shared `useDialog` hook (extend `lib/use-escape-key.js`): on open,
  focus the first field and set `role="dialog" aria-modal="true"`; trap Tab; restore focus on close.
  Apply in `pages/index.js` (~line 1718), `components/ReportButton.js`, `components/AuthModal.js`.

### F10 — Book pages say "View on Amazon" for non-Amazon links and show a favicon as the cover (Major, trust)
- **Workflows:** V16.
- **Today / why:** `pages/resource/[id].js` (~line 405) hard-codes the label for `Type = Book`; the
  sampled book links to `us.elsevierhealth.com` (403 to a plain GET), its icon is a tiny Elsevier
  favicon, no ratings/pages are shown. A wrong store name on a green button reads as carelessness.
- **Proposed fix (S):** derive the label from the URL host (`amazon.` → "View on Amazon", otherwise
  "Where to buy →" / "View at <host>"); for books try the Open Library ISBN/title cover before the
  favicon rung in `lib/image-ladder.js` and show a letter/placeholder tile rather than a favicon.
- **Decision:** see section 6 (Amazon vs publisher links).

### F11 — "Today's commute" shows raw sponsor boilerplate as the description (Minor/Major — first screen)
- **Workflows:** V01, V02 (the sweep rated this Minor/Major; it is here because it is the first
  text every visitor reads).
- **Today / why:** the hero read "ENDO HANDS-ON COURSE REGISTRATION SPONSOR: Garrison Dental
  Solutions. Use code 26PODCAST… https://www.garrisondental.com/…" on desktop and phone — the
  opposite of the redesign's "answers what is this about".
- **Proposed fix (S):** in `pages/api/featured-episode.js` run the text through
  `cleanEpisodeDescription` (`lib/clean-description.js`) and skip leading lines containing URLs,
  "SPONSOR" or promo codes before `clip(…, 460)`; same for `SpotlightCard` descriptions.

### F12 — Three "private" resource columns are readable by anyone (Major)
- **Workflows:** X14.
- **Today:** migration `0021_resources_read_tighten.sql:17-18` revokes SELECT on
  `submitter_email, editor_notes, voice_note` from `anon`/`authenticated`, but both roles still hold
  table-level SELECT on `resources` (Supabase's default grant), and in Postgres a column-level REVOKE
  does not subtract from a table-level GRANT — so it was a no-op. Verified live as `anon`: all three
  columns readable on 663 rows; today 1 `voice_note` (an internal AI-voice audit note) is exposed,
  0 emails. CLAUDE.md documents this control as in place; it is not.
- **Why it matters:** the first published visitor submission with an email makes that email public;
  editor notes typed in the admin editor are public.
- **Proposed fix (M, migration):** move the three columns to a private table and drop them from
  `resources`:
  ```sql
  create table public.resources_private (
    resource_id text primary key references public.resources(id) on delete cascade,
    submitter_email text, editor_notes text, voice_note text);
  insert into public.resources_private select id, submitter_email, editor_notes, voice_note
    from public.resources where coalesce(submitter_email, editor_notes, voice_note) is not null;
  alter table public.resources_private enable row level security;  -- no policies = service role only
  alter table public.resources drop column submitter_email, drop column editor_notes, drop column voice_note;
  ```
  Teach `lib/resources-db.js` (`FIELD_MAP`) / `lib/resources-db-admin.js` to read and write them via
  the private table (admin only). The lighter alternative (revoke table SELECT, grant per column)
  breaks every `select('*')` under PostgREST — prefer the split. Update CLAUDE.md afterwards.

### F13 — Any signed-in user can give themselves the "✓ Verified" badge (Major)
- **Workflows:** X14 (related to F14).
- **Today:** the `profiles` UPDATE policy is `auth.uid() = id` with no column limit and
  `authenticated` may UPDATE every column, including `npi_verified` and `role`. A
  `PATCH /rest/v1/profiles?id=eq.<me> {"npi_verified": true}` makes the nav (`SiteNav.js:106`,
  `pages/index.js:1233`) and comments (`Community.js:196`) show "✓ Verified". Live: 0 of 10 profiles
  verified, so nothing is wrong yet.
- **Why it matters:** the badge is the trust signal the voting roadmap rests on.
- **Proposed fix (S, migration):**
  ```sql
  revoke update on public.profiles from authenticated, anon;
  grant update (full_name, avatar_url, specialty, role, province_state, npi_number, career_stage,
                focus_areas, interests, onboarding_completed_at) on public.profiles to authenticated;
  ```
  (`lib/auth-context.js:60` updates with explicit keys, so column grants are safe.) Set `npi_verified`
  only from a server route after an NPPES lookup. Free extras from the advisors: `revoke execute` on
  `handle_new_user()` from anon/authenticated; `resource_recency_signals` → `security_invoker = true`.

### F14 — The site promises an NPI verified badge but there is nowhere to enter an NPI (Major, trust)
- **Workflows:** D16, D02.
- **Today / why:** Privacy ("Your NPI number, if you want a verified badge"), Terms §5 and the
  sign-in modal footer describe the feature as live; `pages/profile.js` has no NPI field and
  `profiles.npi_verified` is false for everyone. A promise the product cannot keep costs trust.
- **Proposed fix:** (a) build it — 10-digit + Luhn check on `/profile`, badge only after server-side
  NPPES verification (M, pairs with F13) — or (b) remove the three mentions from
  `components/AuthModal.js`, `pages/privacy.js`, `pages/terms.js` until voting ships (S). **Decision**
  (section 6).

### F15 — Applying an edit proposal writes any field, including scores and status (Major)
- **Workflows:** A04, O11.
- **Today:** `pages/api/admin/edit-proposals.js:46-54` copies *every* key in `changes` into the
  resource, and `rowFromFields` accepts any name in `FIELD_MAP` — Status, Expert Score, Voice Status,
  Editor's Pick, Editor Notes… The creator UI sends six fields, but the RLS insert policy checks the
  claim, not the JSON, so an approved owner can POST any `changes` via REST and one habitual admin
  click applies it. No check that the proposal is still pending or that `diff.old` matches the live
  value. (RLS itself passed: owners cannot write another show's content or self-approve.)
- **Why it matters:** "claiming never changes your score" is currently a UI convention only.
- **Proposed fix (S, server + migration):** in `edit-proposals.js` an
  `ALLOWED = new Set(['Name','URL','Description','Image URL','Host or Author','RSS Feed URL'])`,
  400 on other keys, require `status === 'pending'`, warn when `diff.old` differs. Structurally:
  ```sql
  create or replace function public.proposal_keys_allowed(changes jsonb) returns boolean
  language sql immutable as $$ select coalesce(bool_and(k in ('Name','URL','Description',
    'Image URL','Host or Author','RSS Feed URL')), true) from jsonb_object_keys(changes) k $$;
  alter table public.resource_edit_proposals add constraint resource_edit_proposals_keys_chk
    check (public.proposal_keys_allowed(changes) and pg_column_size(changes) < 20000);
  ```

### F16 — Visitor submissions: duplicates accepted silently, AI-guessed scores written, feed unverified (Major)
- **Workflows:** S03 (fail), S02, A02, S04.
- **Today:** `pages/api/submit.js` dedupes only via the database unique-feed index (`:132-138`);
  `lib/dedupe-keys.js` (the Research agent's URL/name keys) is not imported and the stored RSS URL is
  Perplexity's unverified guess (`:118`, no `resolvePodcastFeed`) — so a podcast resubmitted with a
  different feed, or any book/YouTube/software submitted twice, becomes a second Draft with no
  message. `:125-129` writes the AI's guessed five sub-scores, so an approved submission shows a
  partly fabricated Final Score until the Monday recompute and the judge reach it (Research-agent
  rows write no scores). No submitter email is captured. `verifyTurnstile` (`:8-16`) has no
  try/catch or timeout (a Cloudflare outage = generic 500); `analyzeUrl` (`:43-51`) has no timeout.
- **Why it matters:** duplicates waste Andrei's review time and a visitor is never told; fabricated
  scores break the scoring promise.
- **Proposed fix (M):** before `adminCreateResource`, load live resources and compare `normalizeUrl`
  and `normalizeName` (same Type); for podcasts call `resolvePodcastFeed({ name, url, hintFeed })`
  and compare `normalizeFeedUrl`; on a hit return 409 "already listed" with the existing link; store
  only the verified feed; drop the five score fields; accept an optional validated `email` into
  `submitter_email` (after F12). Share `verifyTurnstile`/`clientIp` from `report.js` as
  `lib/turnstile.js` (first hop of `x-forwarded-for`, fail closed); `AbortSignal.timeout(25000)` on
  Perplexity; per-IP daily cap (e.g. 5). On approve of a Podcast call `harvestShow(id)` best-effort.
  **Decision:** section 6 (blank scores until computed; email field).

### F17 — Admin login has no rate limit; cron secret accepted in the URL (Major)
- **Workflows:** X13, A07.
- **Today / why:** `pages/api/admin/auth.js:12-25` compares in constant time, fails closed and sets a
  signed HttpOnly cookie (good) but has no lockout, rate limit or Turnstile — one password gates
  publishing, unpublishing and emailing owners as hello@. `change-password.js:15` compares with `!==`.
  Cron/briefing routes accept `?secret=` in the query string, which lands in Vercel logs.
- **Proposed fix (S):** Turnstile on the admin login + verify in `auth.js`; an `admin_login_attempts`
  table (IP hash, timestamp), refuse after 10/hour; constant-time compare in `change-password.js`;
  Bearer header only for the cron secret.

### F18 — No DMARC record, so alert and owner emails risk spam or rejection (Major)
- **Workflows:** X16, O13.
- **Today (DNS, 2026-12-15):** SPF on the apex and on `send.thedentalcommute.com`, Resend DKIM and
  the send-subdomain MX are present; `_dmarc.thedentalcommute.com` is NXDOMAIN. Gmail and Yahoo
  require DMARC for domain senders. Code side passed (from hello@, reply-to hello@, BCC, working
  `/my-resources` link). `ALERT_EMAIL_FROM` lives in Vercel and could not be verified from code — if
  unset, alerts fall back to `onboarding@resend.dev`, which only delivers to the Resend account's own
  address.
- **Why it matters:** claim alerts and owner outreach that land in spam are the same as not sent.
- **Proposed fix (S, Cloudflare DNS, no code):** TXT `_dmarc.thedentalcommute.com` =
  `v=DMARC1; p=none; rua=mailto:hello@thedentalcommute.com; adkim=r; aspf=r`; after two clean weeks
  move to `p=quarantine`. Send a test alert and check Gmail "Show original" for
  `spf=pass dkim=pass dmarc=pass`. Confirm `ALERT_EMAIL_FROM` is set in Vercel.

### F19 — Signed-in writes that fail do so silently (Major)
- **Workflows:** D18, O03, A03.
- **Today:** `components/ClaimButton.js:75-86`, `pages/creator/[id].js:116-125` (`submitProposal`)
  and `:129-132` (`saveOwnerContent`) do `if (!error) {…}` with no else; `lib/bookmarks-context.js:43`
  and `lib/votes-context.js:60` swallow with `catch {}`. With an expired session, an RLS refusal or a
  unique violation the user presses Submit and nothing happens (`PinButton.js:73-79` is the good
  example). Related: one live resource has **two approved claims**; the second owner's content upsert
  is refused by RLS — silently.
- **Why it matters:** an owner who "saved" a bio that never appeared will not try again.
- **Proposed fix (S–M):** shared `lib/supabase-errors.js` → `isAuthError(err)`; an `error` state +
  inline message in `ClaimButton`, `creator/[id].js` and the bookmark/vote contexts; on an auth error
  open the sign-in modal. In `pages/api/admin/claims.js` refuse approve when another user already
  holds an approved claim (show the existing owner in the Claims tab), set `reviewed_by`, and add a
  partial unique index `(resource_id) WHERE status = 'approved'` after cleaning up the live duplicate.

### F20 — A dentist cannot delete (or edit) their own comment (Major)
- **Workflows:** D07.
- **Today / why:** `components/Community.js` renders comments with only an "▲ Helpful" upvote; no
  delete control exists, so a typo or regret is permanent. Whether `comments` even has an own-row
  DELETE policy is unverified (the table was created outside `supabase/migrations/`; the sweep could
  not probe deleting another user's comment). Related Minor: since migration 0017 hid profiles, the
  `profiles(...)` join in `Community.js:48` is null for everyone but yourself, so every *other*
  commenter renders as "Dental Professional" with no specialty or badge.
- **Proposed fix (S):** add Delete for `c.user_id === user.id` in `Community.js` with confirm;
  check/add an own-row DELETE policy on `comments` in the dashboard and record it as a migration; for
  attribution, snapshot `specialty`/`province_state` onto the comment row (as pins do) or add a
  `comment_authors` view exposing only `id, full_name, specialty, npi_verified, province_state`.
- **Decision:** section 6 (allow deletion? allow editing?).

### F21 — The owner's logo replaces the icon only on the resource hero, not "everywhere" (Major for owners)
- **Workflows:** O07.
- **Today / why:** `lib/image-ladder.js` sees the owner logo only when the page passes it in `before:`;
  `pages/resource/[id].js` does, but `pages/saved.js`, `components/Pinboard.js`, `FeaturedCards.js`,
  the home ranking in `pages/index.js` and the `/api/airtable` card data never read
  `resource_owner_content.logo_url`. Verified: hero showed the owner logo, `/saved` still the Libsyn
  art. A broken logo URL also shows a broken-image square in the editor while still saying "✓ Saved"
  (the public page correctly falls back and erases nothing) — the owner never learns it is not showing.
- **Proposed fix (M):** expose `logo_url` on the resource record (join in `lib/resources-db.js` → an
  `Owner Logo URL` field) so every `resourceImages(f)` call gets it first; in `pages/creator/[id].js`
  on `onError` of the preview show "This image can't be loaded".

### F22 — `/my-resources` is unreachable from the menus (Major for owners)
- **Workflows:** O04, O05, O01.
- **Today / why:** the account dropdown in `components/SiteNav.js` has no "My resources"; after
  approval the only entry point is "✓ Manage this listing →" at the very bottom of the resource page,
  and the claim button itself sits ~2,710 px down (three screens). Owners we court will not find either.
- **Proposed fix (S):** a "My resources" menu item when the user has any `resource_claims` row; a
  quiet "Is this your show?" text link in the hero utility row next to ⚑ Report.

## 3. Fix soon — Minor

| ID(s) | Issue | Proposed fix | Effort |
|---|---|---|---|
| X02, X18 | `/privacy` and `/terms` carry `<meta name="robots" content="noindex">` (`pages/privacy.js:34`, `pages/terms.js:16`) | Remove both metas — legal pages are a trust signal linked from every footer (decision, section 6) | S |
| X04, X03 | `/browse` has a canonical but no `og:url`; `/about` lacks `twitter:card`; episode OG image is a 1.4 MB Podbean logo | Add `og:url` = canonical in `pages/browse.js`; add `twitter:card` to `about.js`; proxy/resize OG images (ties to F2) | S |
| X06 | axe: 144 low-contrast nodes (`#888/#999/#777` greys, YouTube red `#e52d27`); player artwork link unnamed (`PlayerBar.js` ~249); no `<main>` landmark on any page | Darken secondary text to `MUTED` (#6f6f6a), red to `#c4221d`; `aria-label="Open episode page"`; wrap page content in `<main>` on index, resource, episode, browse, about, privacy, terms | S |
| X08 | `livePulse` dot keeps animating under `prefers-reduced-motion` (`pages/index.js`) | Wrap in `@media (prefers-reduced-motion: no-preference)` | S |
| X12 | No Content-Security-Policy header (tracked follow-up in `next.config.js`); otherwise HSTS, XFO, nosniff, Referrer-Policy present | Add a report-only CSP first, then enforce | M |
| X20 | 3 of 40 episode pages overflow on a phone: unbroken URL / `[audio:…]` shortcode in `pages/episode/[id].js` description | `overflowWrap:'anywhere'` on that paragraph and in `AllEpisodes.js`; strip `[audio:…]`/"Podcast: Download" in `lib/clean-description.js`; manually click `/episode/34262` (Blubrry 404) | S |
| L12 | A 3 h 10 m episode shows "190:28" in the bar (`fmt()` in `PlayerBar.js`) | Format `h:mm:ss` when ≥ 1 h | S |
| L06 | Anonymous listeners lose position on reload (signed-in restore works) | Persist `{episode, position}` in localStorage; offer "Resume where you left off" | S |
| V04 | "For your specialty" chip shown even when the API fell back to the global pick | Show the chip only when `featured.pick` matched | S |
| V13 | Hero ★ pill has no tooltip (the ⓘ lives only in Score Breakdown) | Reuse the popover on the pill | S |
| V14 | In-show search for "implant" returns 87 hits whose first titles contain no "implant" (FTS over notes) | Rank title matches first in `lib/resource-episodes.js`; show a "matched in show notes" snippet in `AllEpisodes.js` | S |
| V27, D20 | A same-day duplicate report returns `{duplicate:true}` but `ReportButton.js` says "Thanks" again; signed-in reporters are indistinguishable from anonymous | Show "Already received — thank you"; record `user_id` when a bearer token is present | S |
| V24 | Hide-AI-voices effect could not be observed in the anonymous sweep (the one Confirmed show was not in that day's feeds); the signed-in sweep (D13) did see it absent while on | No defect; re-check after F3 brings fresh episodes | — |
| S01 | Workflow expects name/URL/type/category/description/email; live form is URL-only by design | Update the workflow row; optionally add the email field (F16) | S |
| Nav | Inner pages still use the old `SiteNav` (135 px round logo on phone, green Submit button) while the home has the redesigned nav | Port the redesigned nav to `SiteNav.js` | S |
| X19, V01 | Image-ladder fallbacks log 1–3 console 404/ORB errors on most pages (cosmetic, hides real errors) | Probe fallbacks with `fetch` HEAD or `onerror` without logging; or skip YouTube-thumb when no handle | S |
| D05, D11 | `GET …/listening_progress?episode_id=eq.X` returns 406 on every play — `.single()` on a row that may not exist (`lib/player-context.js` ~199) | Use `.maybeSingle()` | S |
| D11 | Home "Recently Listened" row never rendered after playing; `/my-listening` itself correct. **Confirmed 2026-12-25:** the published signed-in layout had the `recently_listened` block switched *off*. **Resolved 2026-12-25:** switched on (first row for signed-in visitors) in the `home_layout` table, draft and published; the row still hides itself for listeners with no history. | Done (database change, no code) | — |
| D12 | New accounts get no hint that personalisation exists | One-line nudge "Pick your interests in Profile to tune these rows" in `PersonalFeed.js` | S |
| D15 | Delete-account confirmation does not say what is deleted or that pins/comments/owner content disappear publicly; `reviewed_by` on claims/proposals has no `ON DELETE` rule | Expand the copy in `pages/profile.js`; add `on delete set null` | S |
| — | `/favicon.ico` is a 404 HTML page (`public/` has only `favicon.svg`, no `<link rel="icon">`) | Add an `.ico`/PNG and the link in `_document.js` | S |
| D11 | `/my-listening` rows have no solid background; the cream dot grid shows through | Add a background to the row in `pages/my-listening.js` | S |
| O10 | Judge rationale has dangling spaces before full stops where citation markers were stripped ("…Dentistry Today .") | Trim in `lib/score-judge.js` or on render in `creator/[id].js` | S |
| O14 | Rejected claim: UI shows "Re-submit claim" / "we followed up by email" but no reason text and no contact link on the rejected card; email only goes out if Andrei presses Send (not exercised — claim was approved) | Add a `rejection_note` column shown under Re-submit; add the hello@ link in `pages/my-resources.js` | S |
| O11 | `/api/creator/resource?id=` is unauthenticated and returns Draft/Rejected/Archived resources (incl. Score Rationale, RSS) to anyone (no PII) | Require a Bearer JWT and an approved claim, or filter `status = 'Published'` | S |
| O11 | `resource_owner_content.logo_url` / `featured_episode_ids` unvalidated | CHECK `logo_url ~* '^https://'`; validate episode ids belong to the show | S |
| O03, X13 | `contact_email` has no server/DB validation; no per-user cap on claims, comments or votes (one account could file a pending claim on ~660 resources, each emailing Andrei) | Email-format CHECK; daily unique index per user as `pins` does, or a count check in the insert policy | S |
| O15 | One Published feed-less podcast (`recUWnc1TLw5xyl4o`, since 2026-08-03) never healed; `repairMissingFeeds` runs only with leftover cron budget and persists nothing | Write attempts to `harvest_state` (`no_feed_found`); run repair before tagging; "Podcasts without a feed" + "Resolve now" in the admin panel | S |
| A02 | Approve does not check Name/URL/Type present; no harvest kicked off (first visitor triggers refresh-on-view) | Validate on approve; call `harvestShow` best-effort (in F16) | S |
| A06 | Research inserts set no `Status` → rows land as `status = NULL`, not `Draft` (hidden from public, but admin filters on Draft miss them) | Add `Status: 'Draft'` in `research.js`; backfill `update resources set status='Draft' where status is null` | S |
| A07 | Scoring status panel has no "stale run" warning and no alert if the cron stops (it has run daily at 07:00 UTC; last 10 runs healthy) | Warn when `max(ran_at) < now() - 2 days`; add a digest line | S |
| A10 | Morning digest leaves no record it was sent | Log a `scoring_runs` row `kind:'digest'` | S |
| X14 | `votes`, `comments`, `comment_upvotes`, `pins`, `resource_owner_content` expose `user_id` to anonymous readers — an opaque but stable key that links one person's pins, comments and owned shows | Views omitting `user_id` (or `security_invoker` views + revoke direct SELECT from anon) | M |
| X17 | `track('search', { search_term })` ships raw search text to GA; no consent mechanism although profiles include Canadian provinces; hard-coded GA id fallback in `_app.js` | Drop terms over ~60 chars; Consent Mode default `denied` outside the US with an on/off on `/privacy`; remove the fallback once the env var is set | S |
| X01 | `sitemap-episodes.xml?p=0` lists 40,253 URLs (limit 50,000); paging exists (`?p=1` empty) | No action; watch the count | — |

## 4. Passed

**First-time visitor (V, X).** The first screen renders correctly on desktop and phone (no
horizontal scroll, Play 0.69 screens down), audio starts 1.6 s after Play, the specialty pick scopes
featured/search/feed and survives reload, search puts episodes first then shows & books, the empty
state offers two ways back, carousels swipe/arrow-scroll with no broken images, The Index tabs
re-filter and open the full ranking, "Fits your commute" gives one episode per show and is
remembered, every resource type's page is complete with working outbound links, the score tooltip
explains the five parts, episode pages have canonical = og:url, 404s are friendly, footer/About are
accurate (counts match the API), the Pinboard is anonymous, signed-out Save/Follow/Pin open the
sign-in modal, the site works with JavaScript off, sitemaps are valid (30/30 sampled URLs 200),
private pages are noindex, OG tags present, tablet width sane, every public API answers under 1.3 s
cold and is a CDN HIT second time, GA4 events fire, legal pages are current, 40/40 random resource
and 40/40 random episode pages were healthy, security headers are set and no secret appears in any
of the 35 client bundles.

**Listener (L).** Play/pause/scrub/speed all respond and the speed persists; playback survives
navigation; a second episode cleanly replaces the first; signed-out Save prompts sign-in; Share
offers X / LinkedIn / Email / Copy link with a working URL; the AI-voice vote popover works up to the
Turnstile gate.

**Signed-in dentist (D).** First sign-in creates a profile with nothing required and the onboarding
quiz appears once; the profile specialty drives the home picker and feeds; follow/unfollow, `/saved`,
saving an episode from the player, Helpful toggling with a correct count, pin / database-enforced
second-pin refusal (`409 pins_one_per_user_per_day`) / unpin from board and page / episode pins,
`/my-listening` progress, personal feed rows after setting interests and following a show, the
hide-AI-voices toggle (persists and hides the Confirmed show), two tabs without a crash, and sign-out
clearing all local personal state all work; the delete-account route verifies the caller's JWT and
removes every child table in order, with cascades as a second net.

**Resource owner (O).** Claim from signed-out resumes after sign-in with the form prefilled; the
claim shows "pending" and posts the owner alert; `/my-resources` and `/creator/[id]` show the right
states before and after approval; bio and vision publish instantly; featured episodes badge in place
and the ★ toggle filters; a name edit goes to the queue, never live, with "under review" shown; the
sub-scores and judge rationale read as specific and respectful; RLS refuses edits to shows the user
does not own and prevents self-approval; the approval email draft has the right from/reply-to/BCC.

**Submitter, admin and cron (S, A, X).** Submit validation blocks empty/bad URLs client-side; the
scoring cron has run every day at 07:00 UTC (Monday = data recompute, other days = judge batch) and
logs to `scoring_runs`; the morning digest sends only when something is pending; the Research agent
dedupes by name/URL/feed, verifies feeds and writes no scores; row-level security is on for all 28
tables with 7 intentionally service-role-only.

## 5. Not testable by automation — Andrei's 10-minute manual checklist

1. **D01 — Google sign-in on a laptop.** Signed out, click Follow on a resource page, sign in with
   Google. Expect: back on the *same* page, signed in, name/avatar in the nav, Follow active.
2. **D17 — Sign in on a phone.** Repeat on your phone. Expect: modal fits; the redirect returns to the page.
3. **D14 — Sign out with a real Google session.** Sign out, then check a second device/browser where
   you were also signed in. Expect: it is signed out too within a minute. (With an injected test
   session the server call `POST /auth/v1/logout?scope=global` answered **403** — probably a test
   artefact, but confirm.)
4. **L05 — Lock-screen / headphones controls.** Play, lock the phone. Expect: title and artwork on the
   lock screen; play/pause and skip work.
5. **L11 — iOS Safari, screen off.** Start an episode, turn the screen off. Expect: audio continues 2+ min.
6. **O12 — Share preview.** Paste a resource link and an episode link into WhatsApp and a LinkedIn
   draft; also tap Share in the player on your phone (L10). Expect: title, description and image show
   (the episode image is 1.4 MB; a blank preview is the X03 Minor); the native share sheet opens.
7. **D20 — Report as a signed-in user.** On an episode page: ⚑ Report, a reason, tick "Verify you
   are human", Send. Expect: "Thanks". Report it again: today it says "Thanks" again (V27 Minor).
8. **S02 — One real submission.** Nav Submit, paste the URL of a dental podcast not yet listed, tick
   Turnstile, submit. Expect: "Thanks for the suggestion! We found <name>…"; an alert email; the row in
   admin Submissions.
9. **S03 — One duplicate.** Submit the URL of a podcast that *is* listed. Expect: "already on The
   Dental Commute". If it is accepted as a new Draft, that confirms F16.
10. **A01 — Admin login.** Wrong password, then right one, then close and reopen the browser. Expect:
    readable error, then access, then still logged in.
11. **A02 — Approve the submission from step 8.** Expect: on the site within ~5 minutes with a score
    (does the score look like an AI guess? — F16).
12. **A03 — Approve a claim and send the owner email.** Claims tab, any pending claim (or re-approve
    the QA one before cleanup). Expect: editable draft; Send; it arrives from hello@, reply-to hello@,
    BCC copy in your alerts inbox; the `/my-resources` link works.
13. **O13 — Read that email as the owner.** Gmail "Show original": `spf=pass dkim=pass dmarc=…`
    (DMARC shows missing until F18).
14. **A04 — Edit proposal.** Reject the QA proposal "QA test – please ignore" (do not apply); apply a
    real one. Expect: resource updates, proposal shows applied.
15. **A05 — Resolve a report.** Resolve the report from step 7. Expect: leaves the open queue; nothing hidden.
16. **A08 — Confirm an AI voice.** Set a Suspected show to Confirmed, open its page. Expect: the AI-voice
    badge appears only after Confirm; Clear removes it.
17. **A09 — Change the home layout.** Move or hide one row, publish, reload the home page signed in
    and out. Expect: change shows for the right audience; The Index Top 10 still renders. Check whether
    the `recently_listened` block is in the published layout (D11 Minor — **done 2026-12-25**, the
    block is on for signed-in visitors).

## 6. Decisions needed from Andrei

1. **NPI verified badge (F13, F14):** build it now (profile field + NPPES check + server-only
   `npi_verified`) or remove the promise from the sign-in modal, Privacy and Terms until voting ships.
2. **Comments (F20):** allow dentists to delete their own comments (recommended) — and edit them?
   Should other commenters show specialty/province (snapshot like pins) or stay "Dental Professional"?
3. **Book links (F10):** keep whatever URL is on record (publisher or Amazon) with an honest label, or
   standardise on one store so the button can always say the same thing?
4. **Privacy and Terms indexable (X02):** remove the `noindex` so Google can show them (recommended)?
5. **`/api/upsert-episode` (F1):** harden it to verify against the feed, or delete it?
6. **Visitor submissions (F16):** stop writing AI-guessed scores (the card then shows no Final Score
   for up to a week until the Monday recompute and the judge reach it), and add an optional email field?
7. **Duplicate approved claims (F19):** one live resource has two approved owners — which one keeps it?
8. **Analytics consent (X17 Minor):** add an "Analytics on/off" (Consent Mode denied by default
   outside the US) given Canadian users, or keep the current US-style setup?
9. **Admin login (F17):** Turnstile on the admin login, or only the attempt counter?

## 7. Test data cleanup status

The QA account **`qa-test@thedentalcommute.com`** (user id `5c97ab06-eebc-44a4-a369-fc7dd498886b`,
"QA Test Dentist") and everything it created are **pending deletion, awaiting Andrei's confirmation
of the Supabase delete** (via `/api/delete-account` as that user, or the dashboard):

| Table | Row(s) | Identifying text |
|---|---|---|
| `profiles` | id `5c97ab06-…` | "QA Test Dentist", Endodontics, Dentist, Ohio, Practice owner |
| `comments` | id `99fdc853-d82a-420e-a6b6-ee68189a164b` on `recuMgtcuk4r6L99F` | "QA test comment – please ignore" — **publicly visible** on Dental Drill Bits |
| `resource_claims` | id 5 on `recuMgtcuk4r6L99F` | approved, role "QA tester (please ignore)" |
| `resource_owner_content` | resource `recuMgtcuk4r6L99F` | bio/vision "QA test … – please ignore", logo `https://thedentalcommute.com/logo.png`, featured [618379, 613889] — **publicly visible** (purple "From the creator" block, ★ Featured badges, site logo as show icon) |
| `resource_edit_proposals` | id 1 on `recuMgtcuk4r6L99F` | pending, Name → "QA test – please ignore" — reject in admin Claims |
| `bookmarks`, `episode_bookmarks`, `listening_progress` | follow of `recuMgtcuk4r6L99F`; saved episode 613889; progress id 2635 (9 s) | private rows |
| `votes`, `pins`, `resource_reports`, `voice_votes` | none remain | vote toggled off; both pins unpinned; Turnstile blocked reports/votes |
| Alert emails | 2 | "new claim" and "new edit proposal" to `ALERT_EMAIL_TO` — delete from the inbox |

Deleting the auth user through `/api/delete-account` removes every row above (all are in the route's
list, and the FKs cascade). **Nothing from the anonymous sweep needs cleanup:** no report, vote or
submission was sent (Turnstile cannot be automated). Raw results and screenshots live only in the
session scratch directory, not in the repository.

## 8. Re-test, 2026-12-18 (after PRs #122–#129)

Anonymous automated re-run of every row that failed or was partial in pass 1 and can be checked without an account. All 17 checks pass; details and screenshots in the session scratch folder (not in the repo).

| Row | Pass 1 | Now | Evidence |
|---|---|---|---|
| X05 home (F2) | FAIL: 49, LCP 13.3 s, 60.9 MB | PASS | Lighthouse mobile 90, LCP 2.0 s, CLS 0, 2.65 MB |
| X05 resource / episode | PASS | PASS | 97 / 87–96; episode page still carried 8.3 MB of full-size art, fixed in Minor batch 2 |
| V20 (F6) | FAIL: 0 episode links | PASS | /browse?tag=Endodontics 24 of 24 tiles link to the episode page; home 87 |
| L04 (F5) | FAIL | PASS | "Close player" button removes the bar, no console errors |
| L07 (F4) | FAIL | PASS | blocked audio → amber notice with Try again and Go to the show |
| L12 | PARTIAL "190:28" | PASS | 1:11:17 |
| V21 (F8) | FAIL: silent redirect | PASS | /saved, /profile, /my-resources keep their URL and show the sign-in prompt |
| X07 (F9) | FAIL | PASS | Submit, Report and sign-in dialogs: focus moves in, 8 Tabs stay inside, Esc closes, focus returns. Esc does not reach the page while focus is inside the Turnstile iframe (cross-origin limit; the × works) |
| V16 (F10) | FAIL | PASS | "View at Elsevier →", publisher jacket image, no favicon |
| V01 / V02 (F11) | PARTIAL | PASS | hero description is the episode's own text; no URL, sponsor or code; no overflow at 390 px |
| X13 (F1) | FAIL | PASS | fake episode POST → 404 |
| X14 (F12) | FAIL | PASS | 663 public records, none with the three private fields |
| F17 | FAIL | PASS (route) | wrong password → 401 JSON; lockout threshold not exercised |
| X19 / X20 | PASS / PARTIAL | PASS | 20 + 20 random pages: all 200, no overflow at 390 px |

Not re-tested here (need an account or a person): the signed-in rows D02–D20 and O-rows, and the manual checklist in section 5. The DMARC record (F18) is still to be added in Cloudflare by Andrei.

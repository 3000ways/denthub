# Pre-launch hardening: the 100 workflows

**Goal (owner, 2026-12-15):** before promoting The Dental Commute on social media, walk the
site the way real people will, find what breaks or confuses, and **propose fixes only**
(nothing is changed without Andrei's go-ahead).

## Method — why this is predictable

1. **The list is the contract.** Every workflow below has an ID, the steps, the expected
   result and *how* it is checked. The same list is re-run after fixes, so "done" means
   every row passes, not "it felt fine".
2. **Four ways to check, chosen per row** (column *How*):
   - **A** — automated browser sweep as an anonymous visitor (Playwright against the live
     site, desktop + phone widths, console errors and failed requests captured, screenshot
     on failure). Repeatable in minutes.
   - **S** — same sweep **signed in** as a throwaway test account (needs Andrei's OK: a test
     user is created in the live Supabase project and deleted at the end; no Google login
     is involved, the session is injected directly).
   - **C** — code-path review where a browser cannot see the problem (emails, cron jobs,
     security rules, what happens to data).
   - **M** — a 10-minute manual script for Andrei where only a real person can judge it
     (Google sign-in itself, the email he receives, how the share looks in WhatsApp).
3. **One finding = one row in the report**, with: workflow ID, what happened, what should
   happen, severity (**Blocker** = a user cannot finish / data or trust at risk; **Major** =
   finishes but with confusion or a wrong result; **Minor** = polish), and the proposed fix.
4. **Order:** A first (cheapest, most of the public surface), then C on the auth-gated and
   admin paths, then S if approved, then the M script. Each pass ends with a report before
   anything is changed.

Severity is judged from the user's seat: a broken "Play" is a Blocker, an ugly empty state
is Minor.

## The workflows

Personas: **V** first-time visitor (signed out) · **L** listener (player) · **D** signed-in
dentist · **O** podcast / resource owner · **S** submitter · **A** admin (Andrei) ·
**X** cross-cutting (search engines, sharing, phones, resilience, trust).

| ID | Persona | Workflow | Expected | How |
|---|---|---|---|---|
| V01 | V | Open the home page cold on a laptop | First screen shows a playable "Today's commute", a search field, the "I'm a…" picker; no layout jump; no console errors | A |
| V02 | V | Open the home page cold on a phone (390px) | Same content in order, no horizontal scroll, Play reachable without scrolling past 2 screens | A |
| V03 | V | Press Play on Today's commute | Audio starts within 3 s, player bar appears with title, show, scrubber | A |
| V04 | V | Pick a specialty ("I'm an endodontist") | Featured episode, search scope and first Discover carousel change; choice survives a reload | A |
| V05 | V | Search "root canal" from the hero | Episode results first, then shows & books matching; result count sensible; no 500 | A |
| V06 | V | Search for something with no results ("zxqv") | A clear empty state with a way back, not a blank area | A |
| V07 | V | Search with the specialty scope on, then "Search all episodes" | Scope widens, results update | A |
| V08 | V | Search a show name ("Dentalpreneur") | The show appears under "Shows & books matching" and its card opens the resource page | A |
| V09 | V | Scroll Discover carousels | Cards swipe/scroll on phone and with arrows on desktop; images load or fall back to a letter avatar, never a broken-image icon | A |
| V10 | V | Open The Index Top 10 and switch type tabs | Ten items re-filter locally; "See the full ranking" opens the filtered list | A |
| V11 | V | Use "Fits your commute" 15 / 30 / 45+ | Carousel fills with one episode per show of that length; choice remembered | A |
| V12 | V | Open a podcast resource page | Hero (logo, score, badges), All Episodes list newest-first, Claim button, Report link, Share | A |
| V13 | V | Hover / tap the score | Tooltip explains the five components in plain words | A |
| V14 | V | Search inside a show's episode list | Filters that show's episodes only; ★ Featured toggle works if the owner picked any | A |
| V15 | V | Open a YouTube channel resource page | Subscriber count (or none if hidden), recent videos, links open YouTube in a new tab | A |
| V16 | V | Open a book resource page | Cover (Open Library fallback), ratings, buy/learn link works | A |
| V17 | V | Open a software / coaching / CE resource page | No empty "episodes" section for types that have none; outbound link correct | A |
| V18 | V | Open an episode page directly (`/episode/[id]`) | Title, show, description, Play, Save, Pin, Report; canonical set; link back to show | A |
| V19 | V | Open a resource URL that does not exist | Friendly 404, nav present, not a crash | A |
| V20 | V | Browse by tag (`/browse?tag=…`) from a carousel's "See all" | Full list for that tag, header toggle for hiding AI voices, pagination/infinite scroll works | A |
| V21 | V | Click every nav link (Home, Saved, My listening, Profile, About, Submit) signed out | Saved/My listening/Profile prompt sign-in (not a blank page); About and Submit open | A |
| V22 | V | Click every footer link (About, Contact, Privacy, Terms) | Pages load, contact shows hello@ address, no lorem ipsum | A |
| V23 | V | Read About | Explains scoring and who is behind it; no stale claims (e.g., counts, "coming soon" items that exist) | A |
| V24 | V | Toggle "Hide AI-narrated podcasts" on /browse | Confirmed AI shows disappear from feeds and cards; toggle state remembered | A |
| V25 | V | Visit the Pinboard | Shows newest pins with anonymous attribution ("a periodontist in Ohio"); links work | A |
| V26 | V | Click Save / Helpful / Pin while signed out | Sign-in modal opens, explains why; dismissing returns to the page unchanged | A |
| V27 | V | Click Report on a resource | Report form with reasons, Turnstile; submit works; second report same day is politely refused | A |
| V28 | V | Visit with JavaScript disabled or very slow | Server-rendered ranking and resource links still visible (SEO + resilience) | A |
| L01 | L | Play, pause, scrub, change speed | Controls respond; time display correct; speed persists across episodes | A |
| L02 | L | Play an episode, navigate to another page | Playback continues; player bar persists | A |
| L03 | L | Play one episode, then another | Second replaces first cleanly; no double audio | A |
| L04 | L | Close the player | Audio stops; bar disappears; no console error | A |
| L05 | L | Lock-screen / headphones controls (MediaSession) | Title + artwork shown; play/pause works | M |
| L06 | L | Reload mid-episode | Position resumes (or clearly restarts) consistently | A |
| L07 | L | Play an episode whose audio URL is dead | Readable error, not an infinite spinner | A/C |
| L08 | L | Vote "Is this an AI voice?" on the player | Vote recorded once per day; no public label changes | A |
| L09 | L | Save an episode from the player signed out | Sign-in prompt | A |
| L10 | L | Share an episode from the player | Share sheet (phone) or popover (desktop) with a working link | A |
| L11 | L | Play on iOS Safari with screen off | Audio continues | M |
| L12 | L | Very long episode (3 h+) and very short (2 min) | Duration shown correctly; scrubber usable | A |
| D01 | D | Sign in with Google from the modal | Returns to the same page signed in; name/avatar in nav | M |
| D02 | D | First sign-in creates a profile | Profile page shows editable specialty, province/state, NPI; nothing required | S |
| D03 | D | Set specialty on profile | Home picker and feeds follow it | S |
| D04 | D | Bookmark a show, visit /saved | Show appears; unbookmark removes it | S |
| D05 | D | Save an episode from the player, visit /saved | Appears under Saved Episodes with Play | S |
| D06 | D | Mark a resource Helpful | Count +1; toggling off removes; count consistent on card and page | S |
| D07 | D | Comment on a resource | Appears with timestamp; can delete own comment; nobody else's | S |
| D08 | D | Pin a resource, then try a second pin the same day | First works and shows on the board; second gets a clear "one per day" message | S |
| D09 | D | Unpin from the board and from the resource page | Both routes remove it and free the day | S |
| D10 | D | Pin an episode | Board shows the episode pin linking to the episode page | S |
| D11 | D | Visit /my-listening after playing | Recently listened with progress; "Just started" under a minute | S |
| D12 | D | Personal feed on home | Carousels reflect saves/specialty; empty state when new | S |
| D13 | D | Toggle "Hide AI-narrated podcasts" on profile | Same effect as the browse toggle; persists | S |
| D14 | D | Sign out | Nav resets; saved pages prompt sign-in; no stale personal data shown | S |
| D15 | D | Delete account | Confirmation; profile, bookmarks, votes, comments, pins removed or anonymized; sign-in afterwards starts fresh | S/C |
| D16 | D | Enter an NPI | Validation (10 digits); verified badge appears only where intended | S |
| D17 | D | Sign in on phone | Modal usable; Google popup/redirect returns correctly | M |
| D18 | D | Session expires | Page recovers gracefully; actions prompt sign-in again | C |
| D19 | D | Two tabs: save in one, view other | No crash; state refreshes on reload | S |
| D20 | D | Report an episode as a signed-in user | Works; still one per day | S |
| O01 | O | Find "Claim this listing" on their show | Visible, explains what claiming gives | A |
| O02 | O | Claim signed out | Prompts sign-in, then continues the claim | S |
| O03 | O | Submit a claim | Status "pending" shown; Andrei receives the alert email | S/C |
| O04 | O | Visit /my-resources while pending | Shows pending state, not an error | S |
| O05 | O | Claim approved → open /creator/[id] | Editor loads: bio, vision, logo URL, featured episodes, proposals form | S |
| O06 | O | Write bio + vision, save | Appears instantly on the public page under "From the creator" | S |
| O07 | O | Paste a logo URL | Replaces the icon everywhere; a broken URL falls back without erasing | S |
| O08 | O | Pick featured episodes | ★ badges appear in place; the ★ toggle filters | S |
| O09 | O | Propose a name/URL/RSS edit | Goes to the review queue, not live; Andrei alerted; owner sees "under review" | S/C |
| O10 | O | Read their sub-scores and the judge's rationale | Plain-English explanation; nothing insulting or hallucinated-looking | S |
| O11 | O | Try to edit a show they do not own (URL guessing) | Refused by the database rules, not just hidden | C |
| O12 | O | Share their listing from the page | Link previews (OG image/title) look right in WhatsApp/LinkedIn | M |
| O13 | O | Receive the "claim approved" email | Correct from-address, reply-to hello@, no broken links | M/C |
| O14 | O | Claim rejected | Email reason; UI state clear; can contact | S/C |
| O15 | O | Their show has no RSS feed yet | Page still works; harvester self-heals the feed later | C |
| S01 | S | Open Submit from the nav | Form with name, URL, type, category, description, email | A |
| S02 | S | Submit a valid resource | Thank-you state; Andrei alerted; appears in admin Submissions | A/C |
| S03 | S | Submit a duplicate (existing feed/name) | Told it is already listed, not silently accepted | A/C |
| S04 | S | Submit with Turnstile failing / bots | Rejected with a readable message | C |
| S05 | S | Submit a bad URL or empty fields | Inline validation, nothing sent | A |
| A01 | A | Log in to /admin | Password login works; wrong password handled; session persists | M |
| A02 | A | Approve a submission → Published | Appears on site within cache time; score computed | M/C |
| A03 | A | Approve a claim and send the owner email | Draft editable; sends from hello@; BCC record | M/C |
| A04 | A | Apply an edit proposal | Resource updates; proposal marked applied | M/C |
| A05 | A | Resolve a report | Report leaves the open queue; nothing auto-hidden | M |
| A06 | A | Run Research for a category | New resources land as Draft with verified feeds; duplicates refused | M/C |
| A07 | A | Check Scoring status | Last run visible; Monday recompute, other days judge | C |
| A08 | A | Confirm an AI voice | Badge appears publicly only after Confirm | M |
| A09 | A | Change home layout | Published layout shows for the right audience; Top 10 still renders | M |
| A10 | A | Morning digest | Sent only when something is pending | C |
| X01 | X | Sitemaps | Valid XML, only public canonical URLs, no 404s in a sample | A |
| X02 | X | robots and noindex | Private pages (saved, profile, admin, creator) noindex; public pages indexable | A |
| X03 | X | Open Graph / Twitter cards on home, resource, episode | Title, description, image present and correct | A |
| X04 | X | Canonical tags | One absolute canonical per page, equal to og:url | A |
| X05 | X | Core Web Vitals (Lighthouse mobile) on home, resource, episode | Performance ≥ 70, no CLS from images/logos, LCP < 3 s | A |
| X06 | X | Accessibility (axe) on main pages | No critical violations; buttons labelled; contrast passes | A |
| X07 | X | Keyboard only | Can reach search, Play, nav; focus visible; modal traps focus and closes on Esc | A |
| X08 | X | Dark mode / reduced motion | Nothing unreadable; no forced animations | A |
| X09 | X | Tablet width (768) | Layout sane between phone and desktop | A |
| X10 | X | Cold start after deploy | First request < 5 s (CDN headers on every API success path) | A |
| X11 | X | Supabase or an RSS host down | Pages degrade with messages, not white screens | C |
| X12 | X | Security headers | HSTS, X-Frame-Options/CSP, no service-role key in any client bundle | A |
| X13 | X | Rate limits and abuse | Report / vote / submit limits hold; no unauthenticated write route | C |
| X14 | X | Cross-user data leakage | A user can read only their own bookmarks, history, claims (RLS review) | C |
| X15 | X | Old links and redirects | `/browse?tag=X&kind=Y` 301s; briefing links 404 cleanly; episode duplicates canonical | A |
| X16 | X | Email deliverability | SPF/DKIM/DMARC for thedentalcommute.com; alerts arrive, not spam | M/C |
| X17 | X | Analytics | GA4 events fire for play/search/pick; privacy page lists providers | A/C |
| X18 | X | Legal pages current | Privacy and Terms mention Supabase, Google sign-in, GA4, OP3, Turnstile; dates | A |
| X19 | X | 100 random resource pages | None 500; none with empty hero or missing name | A |
| X20 | X | 100 random episode pages | None 500; audio URL present; show link valid | A |

## Reporting

Findings go in `docs/qa-findings.md` as they are confirmed, grouped by severity, each with
its workflow ID and a proposed fix. Fixes are **proposed only** until Andrei picks the ones
to build; each build then goes through a normal PR and the affected rows are re-run.

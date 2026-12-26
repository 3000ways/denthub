import { useState, useEffect, useRef, Fragment } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEscapeKey } from '../lib/use-escape-key';
import { useDialog } from '../lib/use-dialog';
import { useAuth } from '../lib/auth-context';
import { listPublishedResources } from '../lib/resources-db';
import { useBookmarks } from '../lib/bookmarks-context';
import { usePlayer } from '../lib/player-context';
import { SignInModal, OnboardingModal } from '../components/AuthModal';
import { BookmarkButton } from '../components/BookmarkButton';
import { BookmarkFeed } from '../components/BookmarkFeed';
import { RecentlyListened } from '../components/RecentlyListened';
import { FeaturedBooks } from '../components/FeaturedBooks';
import { FeaturedCards } from '../components/FeaturedCards';
import { CommunitySection } from '../components/Community';
import { Pinboard } from '../components/Pinboard';
import Footer from '../components/Footer';
import { SpotlightCard } from '../components/SpotlightCard';
import { Carousel } from '../components/Carousel';
import { DiscoverFeed } from '../components/DiscoverFeed';
import { PersonalFeed } from '../components/PersonalFeed';
import { BooksForYou } from '../components/BooksForYou';
import { CEHoursBadge } from '../components/CEHoursBadge';
import { DEFAULT_LAYOUT, resolveLayout, blockHeading } from '../lib/home-layout';
import { recommendEpisodes } from '../lib/onboarding';
import { FeaturedEpisodeCard, useFeaturedPlayback } from '../components/FeaturedEpisodeCard';
import { buildFeatured } from '../lib/featured-episode';
import { useHasClaims } from '../lib/use-has-claims';
import { SpecialtyPicker } from '../components/SpecialtyPicker';
import { TopIndex } from '../components/TopIndex';
import { useSpecialtyPick } from '../lib/use-specialty-pick';
import { findPick } from '../lib/specialties';
import { CommuteFilter } from '../components/CommuteFilter';
import { JournalBriefingsRow } from '../components/JournalBriefingsRow';
import { track } from '../lib/analytics';
import { resourceImages, isFaviconSrc, thumb, thumbAll } from '../lib/image-ladder';
import { useImageLadder } from '../lib/use-image-ladder';

const CATEGORIES = [
  { label:'Podcasts',    types:['Podcast'] },
  { label:'YouTube',     types:['YouTube'] },
  { label:'Books',       types:['Book'] },
  { label:'CE Courses',  types:['CE Website','Course'] },
  { label:'Communities', types:['Community','Forum','Association'] },
  { label:'Coaching',    types:['Coaching','Mastermind','Mentorship'] },
];

// Categories temporarily hidden from the home page (owner decision, 2026-07) until
// there are real partnerships / a bigger user base to justify featuring them. This is
// presentation-only — nothing is deleted from Airtable, and resource pages for these
// items still work if someone has a direct link. Hides the category's nav tab, its
// featured card row, and excludes its resource types from the ranked list, "New this
// week", and search. To bring a category back, remove its label from this list.
const HIDDEN_HOME_CATEGORIES = ['CE Courses', 'Communities', 'Coaching'];
const VISIBLE_CATEGORIES = CATEGORIES.filter(c => !HIDDEN_HOME_CATEGORIES.includes(c.label));
const HIDDEN_HOME_TYPES = new Set(
  CATEGORIES.filter(c => HIDDEN_HOME_CATEGORIES.includes(c.label)).flatMap(c => c.types)
);

const SPECIALTIES = [
  { label: 'General',       value: 'General Dentistry' },
  { label: 'Endodontics',   value: 'Endodontics' },
  { label: 'Orthodontics',  value: 'Orthodontics' },
  { label: 'Periodontics',  value: 'Periodontics' },
  { label: 'Oral Surgery',  value: 'Oral Surgery' },
  { label: 'Prosthodontics',value: 'Prosthodontics' },
  { label: 'Pediatric',     value: 'Pediatric Dentistry' },
  { label: 'Radiology',     value: 'Oral Radiology' },
  { label: 'Anesthesiology',value: 'Dental Anesthesiology' },
  { label: 'Pain',          value: 'Pain' },
];

const TOPICS = ['Clinical','Technology','Leadership','Marketing','Finance & Investment','Practice Growth','Team & HR','Wellness'];

const FONT_BODY = "'Inter', system-ui, -apple-system, sans-serif";
const FONT_DISPLAY = "'Playfair Display', Georgia, serif";
const GREEN = '#0F6E56';
const GREEN_LIGHT = '#E8F5F0';
const BORDER = '#e8e8e8';
// Small labels/eyebrows. The old #bbb/#999 greys failed the 4.5:1 contrast
// standard for small text on the cream background; this passes.
const MUTED = '#6f6f6a';

const DEMO_RESOURCES = [
  { id:'d1', fields:{ Name:'Dental Intel Podcast', Type:'Podcast', URL:'https://dentalintel.com', Description:'Practice analytics and growth strategies for modern dental practices. Hosted by industry leaders covering everything from patient experience to profitability.', 'Host or Author':'Brandon Shird', 'Final Score':94, 'Expert Score':92, 'Community Score':95, 'Popularity Score':93, 'Recency Score':90, 'Clinical Depth Score':96, createdAt:'2025-06-01' }},
  { id:'d2', fields:{ Name:'The Dental Economist', Type:'Book', URL:'https://amazon.com', Description:'A landmark text on practice valuation, associate agreements, and the financial architecture of a thriving dental career.', 'Host or Author':'William Van Dyk', 'Final Score':91, 'Expert Score':90, 'Community Score':92, 'Popularity Score':88, 'Recency Score':85, 'Clinical Depth Score':94, createdAt:'2025-06-03' }},
  { id:'d3', fields:{ Name:'Spear Education', Type:'CE Website', URL:'https://speareducation.com', Description:'World-class continuing education from leading clinicians. Covers occlusion, aesthetics, full-arch restoration, and practice management.', 'Host or Author':'Frank Spear', 'Final Score':93, 'Expert Score':95, 'Community Score':91, 'Popularity Score':94, 'Recency Score':89, 'Clinical Depth Score':97, createdAt:'2025-05-28' }},
  { id:'d4', fields:{ Name:'Dental Nachos', Type:'Podcast', URL:'https://dentalnachos.com', Description:'Real talk for real dentists. Candid conversations about the business of dentistry, burnout, and building a career on your terms.', 'Host or Author':'Ryan Vet', 'Final Score':88, 'Expert Score':87, 'Community Score':90, 'Popularity Score':89, 'Recency Score':92, 'Clinical Depth Score':83, createdAt:'2025-06-05' }},
  { id:'d5', fields:{ Name:'The Endo Files', Type:'Podcast', URL:'https://theendofiles.com', Description:'Dedicated to endodontics — clinical techniques, case discussions, and the latest research in root canal therapy.', 'Host or Author':'Jeremy Erickson', 'Final Score':89, 'Expert Score':91, 'Community Score':88, 'Popularity Score':85, 'Recency Score':87, 'Clinical Depth Score':95, createdAt:'2025-06-06' }},
  { id:'d6', fields:{ Name:'Dentrix Ascend', Type:'Software', URL:'https://dentrixascend.com', Description:'Cloud-based practice management software built for modern multi-location dental groups. Real-time dashboards and integrated billing.', 'Host or Author':'Henry Schein', 'Final Score':86, 'Expert Score':84, 'Community Score':85, 'Popularity Score':90, 'Recency Score':88, 'Clinical Depth Score':82, createdAt:'2025-05-30' }},
];


// Badge shown on non-dental resources recommended by the dental community
function CommunityPickBadge() {
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, fontWeight:700, color:'#B7791F', background:'#FFFBEB', border:'1px solid #F6E05E', padding:'2px 7px', borderRadius:10, letterSpacing:'0.04em', textTransform:'uppercase', flexShrink:0 }}>
      ★ Community Pick
    </span>
  );
}

// Highlights all search terms in a piece of text by wrapping matches in a yellow span.
function Highlight({ text, terms }) {
  if (!text) return null;
  if (!terms || terms.length === 0 || terms.every(t => !t)) return <>{text}</>;
  const pattern = new RegExp(`(${terms.filter(Boolean).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  const parts = text.split(pattern);
  return (
    <>
      {parts.map((part, i) =>
        pattern.test(part)
          ? <mark key={i} style={{ background:'#FFF3B0', color:'inherit', borderRadius:2, padding:'0 1px' }}>{part}</mark>
          : part
      )}
    </>
  );
}

function Logo({ name, size, images }) {
  const { src, imgProps } = useImageLadder(thumbAll(images, 128));
  const sz = size || 32;
  const initial = (name || '?')[0].toUpperCase();
  const radius = sz <= 32 ? 6 : 8;

  const fallback = (
    <div style={{ width:sz, height:sz, borderRadius:radius, background:GREEN_LIGHT, display:'flex', alignItems:'center', justifyContent:'center', fontSize:sz*0.38, fontWeight:600, color:GREEN, flexShrink:0, fontFamily:FONT_BODY }}>
      {initial}
    </div>
  );

  if (!src) return fallback;
  if (!isFaviconSrc(src)) {
    return <img loading="lazy" {...imgProps} alt={name} style={{ width:sz*0.72, height:sz, borderRadius:4, objectFit:'cover', flexShrink:0, boxShadow:'0 2px 8px rgba(0,0,0,0.12)' }} />;
  }
  return <img loading="lazy" {...imgProps} alt={name} style={{ width:sz, height:sz, borderRadius:radius, border:`0.5px solid ${BORDER}`, objectFit:'contain', background:'#fafafa', flexShrink:0 }} />;
}

function VoteButtons({ resourceId }) {
  const [vote, setVote] = useState(null);
  const [counts, setCounts] = useState({ up: 0, down: 0 });

  useEffect(() => {
    const stored = JSON.parse(localStorage.getItem('denthub_votes') || '{}');
    const voteCounts = JSON.parse(localStorage.getItem('denthub_vote_counts') || '{}');
    if (stored[resourceId]) setVote(stored[resourceId]);
    if (voteCounts[resourceId]) setCounts(voteCounts[resourceId]);
  }, [resourceId]);

  function handleVote(dir) {
    const stored = JSON.parse(localStorage.getItem('denthub_votes') || '{}');
    const voteCounts = JSON.parse(localStorage.getItem('denthub_vote_counts') || '{}');
    const current = stored[resourceId];
    const currentCounts = voteCounts[resourceId] || { up: 0, down: 0 };
    let newVote = null;
    let newCounts = { ...currentCounts };

    if (current === dir) {
      // unvote
      newVote = null;
      newCounts[dir] = Math.max(0, newCounts[dir] - 1);
    } else {
      // switch or new vote
      if (current) newCounts[current] = Math.max(0, newCounts[current] - 1);
      newVote = dir;
      newCounts[dir] = newCounts[dir] + 1;
    }

    stored[resourceId] = newVote;
    voteCounts[resourceId] = newCounts;
    localStorage.setItem('denthub_votes', JSON.stringify(stored));
    localStorage.setItem('denthub_vote_counts', JSON.stringify(voteCounts));
    setVote(newVote);
    setCounts(newCounts);
  }

  const net = counts.up - counts.down;

  return (
    <div style={{ display:'inline-flex', alignItems:'center', gap:0, border:`1px solid ${BORDER}`, borderRadius:6, overflow:'hidden', fontFamily:FONT_BODY }}>
      <button onClick={() => handleVote('up')}
        style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 12px', border:'none', borderRight:`1px solid ${BORDER}`, background: vote === 'up' ? GREEN_LIGHT : '#fff', color: vote === 'up' ? GREEN : '#888', cursor:'pointer', fontSize:12, fontWeight: vote === 'up' ? 600 : 400, fontFamily:FONT_BODY, transition:'all 0.15s' }}>
        <span style={{ fontSize:14 }}>↑</span> {counts.up > 0 ? counts.up : ''}
      </button>
      <div style={{ padding:'6px 10px', fontSize:12, color:MUTED, background:'#fafafa', minWidth:28, textAlign:'center' }}>
        {net > 0 ? `+${net}` : net === 0 ? '0' : net}
      </div>
      <button onClick={() => handleVote('down')}
        style={{ display:'flex', alignItems:'center', gap:5, padding:'6px 12px', border:'none', borderLeft:`1px solid ${BORDER}`, background: vote === 'down' ? '#FFF0F0' : '#fff', color: vote === 'down' ? '#c0392b' : '#888', cursor:'pointer', fontSize:12, fontWeight: vote === 'down' ? 600 : 400, fontFamily:FONT_BODY, transition:'all 0.15s' }}>
        <span style={{ fontSize:14 }}>↓</span> {counts.down > 0 ? counts.down : ''}
      </button>
    </div>
  );
}

function ScoreBadge({ score, fields }) {
  const [show, setShow] = useState(false);
  const breakdown = [
    { label:'Expert Score', weight:'25%', value:fields?.['Expert Score'] },
    { label:'Community Score', weight:'25%', value:fields?.['Community Score'] },
    { label:'Popularity Score', weight:'20%', value:fields?.['Popularity Score'] },
    { label:'Recency Score', weight:'15%', value:fields?.['Recency Score'] },
    { label:'Clinical Depth', weight:'15%', value:fields?.['Clinical Depth Score'] },
  ];
  const hasData = breakdown.some(b => b.value != null);
  return (
    <span style={{ position:'relative', display:'inline-block' }} onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:11, fontWeight:600, color:GREEN, background:GREEN_LIGHT, padding:'3px 8px', borderRadius:20, userSelect:'none', fontFamily:FONT_BODY, letterSpacing:0.2 }}>
        <span style={{ fontSize:9 }}>★</span> {score}
      </span>
      {show && hasData && (
        <div style={{ position:'absolute', bottom:'calc(100% + 10px)', left:'50%', transform:'translateX(-50%)', background:'#fff', border:`0.5px solid ${BORDER}`, borderRadius:10, padding:'12px 16px', width:220, boxShadow:'0 8px 32px rgba(0,0,0,0.10)', zIndex:999, pointerEvents:'none', fontFamily:FONT_BODY }}>
          <div style={{ fontSize:11, fontWeight:600, color:'#111', marginBottom:10, paddingBottom:8, borderBottom:'0.5px solid #f0f0f0', letterSpacing:0.3, textTransform:'uppercase' }}>Score breakdown</div>
          {breakdown.map(b => (
            <div key={b.label} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6 }}>
              <div><span style={{ fontSize:11, color:'#555' }}>{b.label}</span><span style={{ fontSize:10, color:MUTED, marginLeft:4 }}>{b.weight}</span></div>
              <span style={{ fontSize:11, fontWeight:500, color: b.value != null ? GREEN : '#ccc' }}>{b.value ?? '—'}</span>
            </div>
          ))}
          <div style={{ display:'flex', justifyContent:'space-between', marginTop:8, paddingTop:8, borderTop:'0.5px solid #f0f0f0' }}>
            <span style={{ fontSize:11, fontWeight:600, color:'#111' }}>Final</span>
            <span style={{ fontSize:11, fontWeight:700, color:GREEN }}>{((s) => Number(s) % 1 === 0 ? Number(s).toString() : s)(score)}</span>
          </div>
          <div style={{ position:'absolute', bottom:-5, left:'50%', transform:'translateX(-50%) rotate(45deg)', width:8, height:8, background:'#fff', border:`0.5px solid ${BORDER}`, borderTop:'none', borderLeft:'none' }} />
        </div>
      )}
    </span>
  );
}

function TrendingCard({ r, rank }) {
  const f = r.fields;
  return (
    <div onClick={() => f.URL && window.open(f.URL,'_blank')}
      style={{ background:'#fff', border:`1px solid ${BORDER}`, borderRadius:8, padding:'18px 18px 16px', cursor:'pointer', minWidth:200, flex:'0 0 200px', transition:'box-shadow 0.15s, transform 0.15s' }}
      onMouseEnter={e => { e.currentTarget.style.boxShadow='0 4px 20px rgba(0,0,0,0.08)'; e.currentTarget.style.transform='translateY(-2px)'; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow='none'; e.currentTarget.style.transform='translateY(0)'; }}
    >
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:12 }}>
        <Logo name={f.Name} size={36} images={resourceImages(f)} />
        <span style={{ fontSize:10, color:'#ccc', fontWeight:500 }}>#{rank}</span>
      </div>
      <div style={{ fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase', color:GREEN, fontWeight:600, marginBottom:5 }}>{f.Type}</div>
      <div style={{ fontSize:14, fontWeight:600, color:'#111', lineHeight:1.25, marginBottom:8, fontFamily:FONT_DISPLAY }}>{f.Name}</div>
      <div style={{ fontSize:11, color:MUTED, marginBottom:10 }}>{f['Host or Author']}</div>
      <ScoreBadge score={((s) => s % 1 === 0 ? s.toString() : s.toFixed(1))(f['Final Score']||0)} fields={f} />
    </div>
  );
}

function NewBadge() {
  return <span style={{ fontSize:9, fontWeight:700, color:'#fff', background:GREEN, padding:'2px 6px', borderRadius:10, letterSpacing:'0.06em', textTransform:'uppercase', marginLeft:8, verticalAlign:'middle' }}>New</span>;
}

// Compact Editor's Pick row — logo, name, type, one-line blurb, score badge.
// Replaces the old heavy two-column pull-quote card.
function EditorsPickRow({ r, onOpen, onSignInRequired }) {
  const f = r.fields;
  const blurb = (f["Editor's Pick Blurb"] || '').trim();
  const score = ((s) => s % 1 === 0 ? s.toString() : s.toFixed(1))(f['Final Score'] || 0);
  return (
    <div
      onClick={() => onOpen(r.id)}
      style={{ display:'flex', alignItems:'center', gap:14, padding:'13px 0', borderBottom:`1px solid ${BORDER}`, cursor:'pointer' }}
      onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
      onMouseLeave={e => e.currentTarget.style.background='transparent'}
    >
      <Logo name={f.Name} size={36} images={resourceImages(f)} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:2 }}>
          <span style={{ fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase', color:GREEN, fontWeight:600 }}>{f.Type}</span>
          <span style={{ fontSize:14, fontWeight:600, color:'#111', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{f.Name}</span>
        </div>
        {blurb && (
          <div style={{ fontSize:12, color:'#888', fontStyle:'italic', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
            &ldquo;{blurb}&rdquo;
          </div>
        )}
      </div>
      <div style={{ display:'flex', alignItems:'center', gap:10, flexShrink:0 }} onClick={e => e.stopPropagation()}>
        <ScoreBadge score={score} fields={f} />
        <BookmarkButton resourceId={r.id} onSignInRequired={onSignInRequired} />
      </div>
    </div>
  );
}

// Editor's Pick section — compact list, ordered by "Editor's Pick Order" field.
function EditorsPick({ picks, onOpen, onSignInRequired }) {
  return (
    <div style={{ marginBottom:52 }}>
      <div style={{ display:'flex', alignItems:'baseline', gap:12, marginBottom:4, paddingBottom:14, borderBottom:'2px solid #111' }}>
        <div style={{ fontSize:17, fontWeight:700, color:'#111', fontFamily:FONT_DISPLAY, letterSpacing:-0.4 }}>Editor&rsquo;s Pick{picks.length > 1 ? 's' : ''}</div>
        <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, fontWeight:600 }}>Hand-picked by Andrei</div>
      </div>
      <div>
        {picks.map(r => (
          <EditorsPickRow key={r.id} r={r} onOpen={onOpen} onSignInRequired={onSignInRequired} />
        ))}
      </div>
    </div>
  );
}

function EssentialsSection({ items, isMobile, onOpen, onSignInRequired, heading }) {
  return (
    <div style={{ marginBottom:52 }}>
      <div style={{ display:'flex', alignItems:'baseline', gap:12, marginBottom:18, paddingBottom:14, borderBottom:'2px solid #111' }}>
        <div style={{ fontSize:17, fontWeight:700, color:'#111', fontFamily:FONT_DISPLAY, letterSpacing:-0.4 }}>{heading || 'The Essentials'}</div>
        <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, fontWeight:600 }}>Start here</div>
      </div>
      <div style={{ borderTop:`1px solid ${BORDER}` }}>
        {items.map((r, i) => {
          const f = r.fields;
          const score = ((s) => s % 1 === 0 ? s.toString() : s.toFixed(1))(f['Final Score'] || 0);
          return (
            <div key={r.id}
              onClick={() => onOpen(r.id)}
              style={{ display:'flex', alignItems:'center', gap:16, padding:'14px 0', borderBottom:`0.5px solid ${BORDER}`, cursor:'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
              onMouseLeave={e => e.currentTarget.style.background='transparent'}
            >
              <div style={{ fontSize:13, fontWeight:600, color:'#ddd', fontFamily:FONT_DISPLAY, width:24, flexShrink:0, textAlign:'right' }}>
                {String(i + 1).padStart(2, '0')}
              </div>
              <Logo name={f.Name} size={40} images={resourceImages(f)} />
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:15, fontWeight:600, color:'#111', marginBottom:3, fontFamily:FONT_DISPLAY, letterSpacing:-0.2, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{f.Name}</div>
                <div style={{ fontSize:11, color:MUTED, display:'flex', alignItems:'center', gap:6 }}>
                  <span style={{ color:GREEN, fontWeight:500, fontSize:10, textTransform:'uppercase', letterSpacing:'0.06em' }}>{f.Type}</span>
                  {f['Host or Author'] && <><span>&middot;</span><span>{f['Host or Author']}</span></>}
                </div>
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:10 }} onClick={e => e.stopPropagation()}>
                <ScoreBadge score={score} fields={f} />
                {!isMobile && <BookmarkButton resourceId={r.id} onSignInRequired={onSignInRequired} />}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// "Recommended for you" — personalized strip driven by the onboarding quiz.
// Episodes are matched by AI-assigned quiz_tags (lib/episode-tagger.js reads
// each episode's own title/description), not resource-level Topic/Specialty
// tags — see recommendEpisodes in lib/onboarding.js. Renders as a row of
// episode cards (reusing SpotlightCard), nothing if there's no match yet.
function RecommendedForYou({ episodes, profile, isMobile, heading }) {
  if (!episodes.length) return null;

  // A short, human sentence describing why these were chosen.
  const bits = [];
  if (profile?.career_stage) bits.push(profile.career_stage.toLowerCase());
  if (profile?.interests?.length) bits.push(profile.interests.slice(0, 2).join(', ').toLowerCase());
  if (profile?.focus_areas?.length) bits.push(profile.focus_areas.slice(0, 2).join(', ').toLowerCase());
  const because = bits.length ? `Based on your interest in ${bits.join(' · ')}` : 'Picked for you';

  const cards = episodes.map(ep => ({
    type: 'podcast',
    url: ep.audio_url,
    show: ep.show_name,
    title: ep.title,
    image: ep.image,
    description: ep.description,
    date: ep.published_at ? new Date(ep.published_at).toLocaleDateString('en-US', { month:'short', day:'numeric' }) : null,
    resourceId: ep.show_resource_id,
    episodeId: ep.id,
    guid: ep.guid,
  }));

  return (
    <div style={{ marginBottom:52, background:'rgba(255,255,255,0.55)', borderRadius:12, padding: isMobile ? '16px 12px' : '28px 28px 20px', border:`1px solid ${GREEN}`, boxShadow:'0 1px 6px rgba(15,110,86,0.08)' }}>
      <div style={{ display:'flex', alignItems:'baseline', gap:12, marginBottom:6, paddingBottom:14, borderBottom:'2px solid #111', flexWrap:'wrap' }}>
        <div style={{ fontSize:17, fontWeight:700, color:'#111', fontFamily:FONT_DISPLAY, letterSpacing:-0.4 }}>{heading || 'Recommended for You'}</div>
        <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:GREEN, fontWeight:600 }}>Personalized</div>
        <Link href="/profile" style={{ marginLeft:'auto', fontSize:12, color:MUTED, textDecoration:'none', fontWeight:500 }}>Edit interests →</Link>
      </div>
      <div style={{ fontSize:12, color:MUTED, marginBottom:16 }}>{because}</div>
      <div style={{ display:'grid', gridTemplateColumns:`repeat(${isMobile ? 2 : 4}, 1fr)`, gap: isMobile ? 8 : 12 }}>
        {cards.map((item, i) => <SpotlightCard key={item.guid || i} item={item} />)}
      </div>
    </div>
  );
}

// Episode row inside the expanded accordion on the ranked list.
// ep comes from podcast-single API: audioUrl, title, image, description, date, guid, durationSeconds, publishedAt
function ExpandedEpisodeRow({ ep, showName, showResourceId, showArt, isFirst }) {
  const { play, pause, resume, isPlaying, currentEpisode, completedIds } = usePlayer();
  const audioUrl = ep.audioUrl;
  const isActive = !!(currentEpisode && (
    currentEpisode.audio_url === audioUrl
  ));
  const isListened = !!(currentEpisode?.id && completedIds?.has(currentEpisode.id) && isActive);

  async function handlePlay(e) {
    e.preventDefault();
    if (isActive) { isPlaying ? pause() : resume(); return; }
    let epData = {
      audio_url: audioUrl,
      show_name: showName,
      show_resource_id: showResourceId,
      title: ep.title,
      image: ep.image || showArt,
      guid: ep.guid || audioUrl,
      duration_seconds: ep.durationSeconds,
    };
    if (epData.guid && epData.show_resource_id && epData.audio_url) {
      try {
        const res = await fetch('/api/upsert-episode', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guid: epData.guid, show_resource_id: epData.show_resource_id,
            show_name: epData.show_name, title: epData.title,
            audio_url: epData.audio_url, image: epData.image,
            published_at: ep.publishedAt, duration_seconds: epData.duration_seconds,
          }),
        });
        if (res.ok) { const { id } = await res.json(); epData = { ...epData, id }; }
      } catch {}
    }
    play(epData);
  }

  return (
    <div onClick={handlePlay}
      style={{ display:'flex', gap:10, alignItems:'center', background: isActive ? '#f0faf6' : '#fff',
        border:`1px solid ${isActive ? GREEN : BORDER}`, borderRadius:7, padding:'8px 10px',
        transition:'border-color 0.15s', cursor:'pointer' }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = GREEN; }}
      onMouseLeave={e => { if (!isActive) e.currentTarget.style.borderColor = BORDER; }}>
      {ep.image && (
        <img loading="lazy" src={thumb(ep.image, 128)} alt={ep.title} style={{ width:42, height:42, borderRadius:5, objectFit:'cover', flexShrink:0 }} />
      )}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:12, fontWeight:600, color: isActive ? GREEN : '#111', lineHeight:1.3 }}>{ep.title}</div>
        {ep.description && (
          <div style={{ fontSize:11, color:'#777', marginTop:2, lineHeight:1.4,
            overflow:'hidden', display:'-webkit-box', WebkitLineClamp:1, WebkitBoxOrient:'vertical' }}>{ep.description}</div>
        )}
        <div style={{ fontSize:11, color:MUTED, marginTop:2, display:'flex', gap:8, alignItems:'center' }}>
          {isFirst && <span style={{ color:GREEN, fontWeight:600 }}>New</span>}
          {ep.date && <span>{ep.date}</span>}
          {isActive && isPlaying && <span style={{ color:GREEN, fontWeight:600 }}>▶ Playing</span>}
        </div>
      </div>
      <span style={{ fontSize:11, color: isActive ? GREEN : '#bbb', fontWeight:500, flexShrink:0 }}>
        {isActive && isPlaying ? 'Pause' : isActive ? 'Resume' : '▶ Play'}
      </span>
    </div>
  );
}

function EpisodeCard({ ep }) {
  const [imgErr, setImgErr] = useState(false);
  const { play, pause, resume, isPlaying, currentEpisode, completedIds } = usePlayer();
  const mins = ep.duration;
  const isActive = !!(currentEpisode?.id && ep.id && currentEpisode.id === ep.id);
  const isListened = completedIds?.has(ep.id);

  function handlePlay(e) {
    e.preventDefault();
    if (isActive) {
      isPlaying ? pause() : resume();
    } else {
      play(ep);
    }
  }

  return (
    <div style={{ display:'flex', gap:14, padding:'16px 0', borderBottom:`1px solid ${BORDER}`, alignItems:'flex-start' }}>
      {/* Thumbnail — clicking it plays */}
      <div
        onClick={handlePlay}
        style={{ width:64, height:64, borderRadius:6, overflow:'hidden', background:'#f0ede8', flexShrink:0,
          cursor:'pointer', position:'relative' }}>
        {ep.image && !imgErr ? (
          <img loading="lazy" src={thumb(ep.image, 384)} alt={ep.title} onError={() => setImgErr(true)}
            style={{ width:'100%', height:'100%', objectFit:'cover' }} />
        ) : (
          <div style={{ width:'100%', height:'100%', display:'flex', alignItems:'center', justifyContent:'center', fontSize:22, color:'#ccc' }}>🎙</div>
        )}
        {/* Play overlay */}
        <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
          background: isActive ? 'rgba(15,110,86,0.7)' : 'rgba(0,0,0,0.3)',
          opacity: isActive ? 1 : 0, transition:'opacity 0.15s' }}
          onMouseEnter={e => { if (!isActive) e.currentTarget.style.opacity='1'; }}
          onMouseLeave={e => { if (!isActive) e.currentTarget.style.opacity='0'; }}>
          <span style={{ color:'#fff', fontSize:20 }}>{isActive && isPlaying ? '⏸' : '▶'}</span>
        </div>
      </div>

      {/* Text */}
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:10, color:GREEN, fontWeight:600, letterSpacing:'0.06em', textTransform:'uppercase', marginBottom:4 }}>{ep.podcast}</div>
        {ep.id ? (
          <Link href={`/episode/${ep.id}`} title="View episode"
            style={{ display:'block', fontSize:14, fontWeight:600, color: isActive ? GREEN : '#111', lineHeight:1.3, marginBottom:5, fontFamily:FONT_DISPLAY, textDecoration:'none',
              overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}
            onMouseEnter={e => e.currentTarget.style.textDecoration='underline'}
            onMouseLeave={e => e.currentTarget.style.textDecoration='none'}>
            {ep.title}
          </Link>
        ) : (
          <div style={{ fontSize:14, fontWeight:600, color: isActive ? GREEN : '#111', lineHeight:1.3, marginBottom:5, fontFamily:FONT_DISPLAY,
            overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>
            {ep.title}
          </div>
        )}
        {ep.description && (
          <div style={{ fontSize:12, color:MUTED, lineHeight:1.5, marginBottom:6,
            overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>
            {ep.description}
          </div>
        )}
        <div style={{ display:'flex', gap:12, alignItems:'center', flexWrap:'wrap' }}>
          {ep.date && <span style={{ fontSize:11, color:MUTED }}>{ep.date}</span>}
          {mins && <span style={{ fontSize:11, color:MUTED }}>· {mins}</span>}
          {isListened && (
            <span style={{ fontSize:10, color:GREEN, fontWeight:600, letterSpacing:'0.05em',
              background:'#E8F5F0', borderRadius:4, padding:'2px 6px' }}>
              ✓ Listened
            </span>
          )}
          {isActive && isPlaying && (
            <span style={{ fontSize:10, color:GREEN, fontWeight:600, letterSpacing:'0.05em' }}>
              ▶ Now playing
            </span>
          )}
          <button onClick={handlePlay}
            style={{ fontSize:11, color:GREEN, fontWeight:500, background:'none', border:'none', cursor:'pointer', padding:0 }}>
            {isActive && isPlaying ? 'Pause' : isActive ? 'Resume' : 'Play ▶'}
          </button>
          {ep.url ? (
            <a href={ep.url} target="_blank" rel="noopener noreferrer"
              style={{ fontSize:11, color:MUTED, textDecoration:'none' }}>
              Open →
            </a>
          ) : ep.id ? (
            <Link href={`/episode/${ep.id}`} style={{ fontSize:11, color:MUTED, textDecoration:'none' }}>
              Open →
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// See the comment where this is rendered. Desktop values are the defaults; the
// media query applies the phone values (isMobile = width < 640).
const HOME_ABOVE_FOLD_CSS = `
.tdc-mob{display:none}
.tdc-desk{display:contents}
.tdc-nav{position:sticky}
.tdc-nav-in{padding:0 36px}
.tdc-navlogo{overflow:hidden;height:44px}
.tdc-navlinks{gap:20px}
.tdc-main{padding:0 36px 100px}
.tdc-topzone{padding:0}
.tdc-hero{padding:40px 0 34px;margin-bottom:44px;border-bottom:1px solid #e3e0d6}
.tdc-dots{background-image:radial-gradient(rgba(140,130,90,0.30) 1px, transparent 1.2px);background-size:22px 22px}
.tdc-hero-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:48px;align-items:start}
.tdc-herotext{text-align:left}
.tdc-h1{font-size:52px;letter-spacing:-1.6px}
.tdc-proof{font-size:17px}
.tdc-feat-ph{min-height:390px}
.tdc-tab{font-size:13px;padding:0 0 14px;margin-right:30px}
.tdc-ph-whatsnew{min-height:800px}
@media (max-width:639px){
  .tdc-mob{display:contents}
  .tdc-desk{display:none}
  .tdc-nav{position:relative}
  .tdc-nav-in{padding:0 16px}
  .tdc-navlogo{overflow:visible;height:auto}
  .tdc-navlinks{gap:12px}
  .tdc-main{padding:0 7px 60px}
  .tdc-main.tdc-filtering{padding-top:12px}
  .tdc-topzone{padding:0 9px}
  .tdc-hero{padding:18px 0 20px;margin-bottom:28px}
  .tdc-hero-grid{grid-template-columns:minmax(0,1fr);gap:16px}
  .tdc-h1{font-size:32px;letter-spacing:-0.8px}
  .tdc-proof{font-size:14px}
  .tdc-feat-ph{min-height:330px}
  .tdc-tab{font-size:14px;padding:10px 0 14px;margin-right:22px}
  .tdc-ph-whatsnew{min-height:640px}
}
`;

// Cached at build time and refreshed at most once every 5 minutes (ISR).
// Resources come from Supabase (Airtable-shaped records, same prop shape).
export async function getStaticProps() {
  try {
    // Drop the AI judge's Score Rationale before shipping: the home page never
    // shows it, and it was ~1/3 of the page's data (~335 KB of 1.07 MB) that
    // every visitor's phone had to download and parse. It's still shown on the
    // resource page and the creator editor, which fetch it themselves.
    const initialResources = (await listPublishedResources()).map(r => {
      const { 'Score Rationale': _omit, ...fields } = r.fields || {};
      return { ...r, fields };
    });
    // "Today's commute" (global pick) rendered on the server so the hero image
    // is in the HTML and preloaded, instead of arriving after a client fetch
    // (QA F2 follow-up: the largest paint used to land ~12 s on slow 4G).
    // Best-effort: a failure here just leaves the client fetch to fill it.
    let initialFeatured = null;
    try { initialFeatured = await buildFeatured(''); } catch (e) { console.error('[home] featured pick failed:', e.message); }
    return { props: { initialResources, initialFeatured }, revalidate: 300 };
  } catch (err) {
    // QA F7: an empty ranking used to be served (and cached) when Supabase
    // hiccuped. Throwing keeps the last good home page instead.
    console.error('[home] getStaticProps failed:', err?.message || err);
    throw err;
  }
}

export default function Home({ initialResources, initialFeatured = null }) {
  const router = useRouter();
  const { user, profile, signOut } = useAuth();
  const hasClaims = useHasClaims(user);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const { bookmarkIds, count: bookmarkCount } = useBookmarks();
  const [showSignIn, setShowSignIn] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [resources, setResources]   = useState(initialResources);
  const [activeCategory, setActiveCategory] = useState(null);
  const [activeSpecialty, setActiveSpecialty] = useState(null);
  const [activeTopic, setActiveTopic] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(initialResources.length === 0);
  const [expandedId, setExpandedId] = useState(null);
  // How many ranked rows to show. Starts at 50 and grows via "Show more".
  const RANKED_PAGE = 50;
  const [visibleCount, setVisibleCount] = useState(RANKED_PAGE);
  const [spotlight, setSpotlight] = useState({ podcasts: [], videos: [] });
  const [spotlightLoaded, setSpotlightLoaded] = useState(false); // reserves What's New space until it arrives (no layout jump)
  const [homeLayout, setHomeLayout] = useState({}); // published layout per audience (admin-composed); empty = use DEFAULT_LAYOUT
  const [homeLayoutLoaded, setHomeLayoutLoaded] = useState(false); // gate settings-driven fetches (Discover) until the layout is known, to avoid a flash of un-curated content
  const [isMobile, setIsMobile] = useState(true);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    // The 'in' check makes deploys order-independent: until migration 0011 adds
    // the column, the profile row won't have the key at all and the quiz stays
    // off (answers couldn't be saved yet). It activates once the migration runs.
    if (user && profile && 'onboarding_completed_at' in profile && !profile.onboarding_completed_at) {
      setShowOnboarding(true);
    }
  }, [user, profile]);

  // Personalized "Recommended for You" episodes — a live query against the
  // episode archive's AI-assigned quiz_tags (see recommendEpisodes in
  // lib/onboarding.js), not the already-loaded Airtable resources. Empty for
  // signed-out users, anyone who hasn't answered the quiz, or while the
  // AI tagging backfill hasn't reached matching episodes yet.
  const [recommendedEpisodes, setRecommendedEpisodes] = useState([]);
  useEffect(() => {
    if (!profile) { setRecommendedEpisodes([]); return; }
    let cancelled = false;
    recommendEpisodes(profile, 8).then(eps => { if (!cancelled) setRecommendedEpisodes(eps); });
    return () => { cancelled = true; };
  }, [profile]);
  const [ytStats, setYtStats] = useState({});
  const [podStats, setPodStats] = useState({});
  const [bookStats, setBookStats] = useState({});
  const [episodeQuery, setEpisodeQuery] = useState('');
  const [episodes, setEpisodes] = useState([]);
  const [episodeLoading, setEpisodeLoading] = useState(false);
  const [episodeSearched, setEpisodeSearched] = useState(false);
  const [episodeCount, setEpisodeCount] = useState(0);
  const [searchAll, setSearchAll] = useState(false); // ignore the specialty boost for one search (?all=1)
  const [episodeNext, setEpisodeNext] = useState(null); // offset of the next results page, or null
  const [episodeMoreLoading, setEpisodeMoreLoading] = useState(false);

  // "I'm a…" pick (hero chips). Stored in the browser; seeded from the profile
  // for signed-in dentists. Scopes the featured episode, the episode search and
  // the Discover feed — it is NOT the ranked-list Specialty filter below.
  const [pickKey, setPickKeyRaw] = useSpecialtyPick(profile?.specialty);
  const pick = findPick(pickKey);
  function setPickKey(next) { setPickKeyRaw(next); track('specialty_pick', { specialty: next || 'cleared' }); }

  // "Today's commute": the playable episode in the hero (see /api/featured-episode).
  const [featured, setFeatured] = useState(initialFeatured && initialFeatured.episode ? initialFeatured : null);
  const [featuredLoaded, setFeaturedLoaded] = useState(!!(initialFeatured && initialFeatured.episode));
  useEffect(() => {
    // The server already rendered the global pick; only fetch for a specialty
    // pick (or when the server had nothing).
    if (!pickKey && initialFeatured && initialFeatured.episode) { setFeatured(initialFeatured); setFeaturedLoaded(true); return; }
    let active = true;
    const qs = pickKey ? `?specialty=${encodeURIComponent(pickKey)}` : '';
    fetch(`/api/featured-episode${qs}`).then(r => r.json())
      .then(d => { if (active) setFeatured(d && d.episode ? d : null); })
      .catch(() => { if (active) setFeatured(null); })
      .finally(() => { if (active) setFeaturedLoaded(true); });
    return () => { active = false; };
  }, [pickKey]);
  const featuredPlayback = useFeaturedPlayback(featured && featured.episode, featured && featured.pick);

  const [submitOpen, setSubmitOpen] = useState(false);
  // Read ?submit=1 after the first paint: the server can't see the URL's query
  // on this static page, so reading it during render made the two disagree.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('submit') === '1') setSubmitOpen(true);
  }, []);
  const [submitUrl, setSubmitUrl] = useState('');
  const [submitEmail, setSubmitEmail] = useState('');   // optional; kept private (resources_private), lets Andrei reply
  const [submitState, setSubmitState] = useState('idle'); // idle | loading | success | error
  const [submitError, setSubmitError] = useState('');
  const [submitResult, setSubmitResult] = useState(null);
  const submitDialog = useDialog(submitOpen, () => setSubmitOpen(false), { label: 'Suggest a resource' });
  useEscapeKey(showUserMenu, () => setShowUserMenu(false));

  useEffect(() => {
    if (document.querySelector('script[data-turnstile]')) return;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.setAttribute('data-turnstile', '1');
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    if (!submitOpen) return;
    const container = document.getElementById('ts-widget');
    if (!container) return;
    function render() {
      if (window.turnstile && container && !container.hasChildNodes()) {
        window.turnstile.render(container, {
          sitekey: '0x4AAAAAADknPTUZKfiTfeQc',
          theme: 'light',
        });
      }
    }
    // Small delay to ensure modal DOM is painted
    const t = setTimeout(render, 100);
    return () => {
      clearTimeout(t);
      if (container) container.innerHTML = '';
    };
  }, [submitOpen]);

  async function handleSubmit(e) {
    e.preventDefault();
    const token = window.turnstile?.getResponse?.();
    if (!token) { setSubmitError('Please complete the human verification.'); return; }
    setSubmitState('loading');
    setSubmitError('');
    try {
      const res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: submitUrl, turnstileToken: token, email: submitEmail.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Something went wrong');
      setSubmitResult(data);
      setSubmitState('success');
    } catch (err) {
      setSubmitError(err.message);
      setSubmitState('error');
      window.turnstile?.reset?.();
    }
  }

  function openSubmitModal() {
    setSubmitUrl('');
    setSubmitState('idle');
    setSubmitError('');
    setSubmitResult(null);
    setSubmitOpen(true);
  }

  useEffect(() => {
    if (initialResources.length === 0) {
      fetch('/api/airtable?table=Resources').then(r => r.json()).then(res => {
        setResources(res.records || []);
      }).finally(() => setLoading(false));
    }

    // Fetch live RSS spotlight data independently
    fetch('/api/spotlight').then(r => r.json()).then(data => {
      const byDate = arr => [...(arr||[])].sort((a,b) => (b.sortDate||0) - (a.sortDate||0));
      setSpotlight({ ...data, podcasts: byDate(data.podcasts), videos: byDate(data.videos) });
    }).catch(() => {}).finally(() => setSpotlightLoaded(true));
    // Fetch YouTube channel stats
    fetch('/api/youtube-stats').then(r => r.json()).then(data => setYtStats(data)).catch(() => {});
    fetch('/api/podcast-stats').then(r => r.json()).then(data => setPodStats(data)).catch(() => {});
    fetch('/api/book-stats').then(r => r.json()).then(data => setBookStats(data)).catch(() => {});
    // Cached site stats (episode count) for the hero stat band
    fetch('/api/stats').then(r => r.json()).then(data => setEpisodeCount(data.episodes || 0)).catch(() => {});
  }, []);

  // Admin-composed home layout. Normally the live *published* layout per audience
  // (empty until the composer publishes → code default). With ?preview=draft
  // (admin only) it instead renders the *unpublished* draft, so the composer's
  // Preview shows pending changes. Gated on router.isReady so query params are
  // populated before we decide which source to read.
  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.preview === 'draft') {
      fetch('/api/admin/home-layout').then(r => r.json()).then(d => {
        if (!d || d.error) return;
        const out = {};
        Object.keys(d).forEach(a => {
          const blocks = Array.isArray(d[a] && d[a].draft) ? d[a].draft : [];
          out[a] = blocks.filter(b => b && b.on).map(b => ({ key: b.key, settings: b.settings || {} }));
        });
        setHomeLayout(out);
      }).catch(() => {}).finally(() => setHomeLayoutLoaded(true));
    } else {
      fetch('/api/home-layout').then(r => r.json()).then(d => setHomeLayout(d || {})).catch(() => {}).finally(() => setHomeLayoutLoaded(true));
    }
  }, [router.isReady, router.query.preview]);

  // Any time the active filter or search changes, collapse the ranked list
  // back to the first page so "Show more" starts fresh for the new view.
  useEffect(() => { setVisibleCount(RANKED_PAGE); }, [activeCategory, activeSpecialty, activeTopic, search]);

  // Activate category filter from ?category= query param (e.g. from "See all" links)
  useEffect(() => {
    if (router.query.category) {
      setActiveCategory(router.query.category);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [router.query.category]);

  function selectCategory(cat) { setActiveCategory(prev => prev === cat ? null : cat); setExpandedId(null); }
  function selectSpecialty(s) { setActiveSpecialty(prev => prev === s ? null : s); setExpandedId(null); }
  function selectTopic(t) { setActiveTopic(prev => prev === t ? null : t); setExpandedId(null); }

  const searchSeq = useRef(0); // only the newest search may show its results
  const lastSearchKey = useRef(''); // what the URL last asked us to search

  async function searchEpisodes(q, { all = false } = {}) {
    if (!q || q.trim().length < 2) return;
    const seq = ++searchSeq.current;
    setEpisodeLoading(true);
    setEpisodeSearched(true);
    setEpisodes([]);
    setEpisodeNext(null);
    setSearchAll(all);
    try {
      // Search our own Supabase episode archive first (instant, full back-catalog,
      // ranked by relevance). The "I'm a…" pick lifts that specialty's episodes
      // to the top; it never hides the rest.
      const res = await fetch(episodeSearchUrl(q, all, 0));
      const data = await res.json();
      let results = data.episodes || [];
      let next = data.nextOffset ?? null;
      // Graceful fallback to the legacy live search if the archive has nothing
      // for this query yet (e.g. during initial seeding).
      if (results.length === 0) {
        const legacy = await fetch(`/api/episodes-search?q=${encodeURIComponent(q)}&max=20`);
        results = (await legacy.json()).episodes || [];
        next = null;
      }
      if (seq === searchSeq.current) { setEpisodes(results); setEpisodeNext(next); }
    } catch { if (seq === searchSeq.current) setEpisodes([]); }
    finally { if (seq === searchSeq.current) setEpisodeLoading(false); }
  }

  function episodeSearchUrl(q, all, offset) {
    const boost = !all && pick ? `&tag=${encodeURIComponent(pick.tag)}` : '';
    return `/api/episode-search?q=${encodeURIComponent(q)}&max=20&offset=${offset}${boost}`;
  }

  async function loadMoreEpisodes() {
    const q = search || episodeQuery;
    if (episodeNext == null || !q) return;
    const seq = searchSeq.current;
    setEpisodeMoreLoading(true);
    try {
      const data = await (await fetch(episodeSearchUrl(q, searchAll, episodeNext))).json();
      if (seq !== searchSeq.current) return;
      setEpisodes(prev => {
        const have = new Set(prev.map(e => e.id));
        return [...prev, ...(data.episodes || []).filter(e => !have.has(e.id))];
      });
      setEpisodeNext(data.nextOffset ?? null);
    } catch { /* keep what we have */ }
    finally { if (seq === searchSeq.current) setEpisodeMoreLoading(false); }
  }

  // The address bar holds the search (?q=, plus &all=1 for "Search all episodes"),
  // so results can be shared and Back returns to the previous screen.
  function setSearchInUrl(q, all) {
    const { q: _q, all: _all, submit: _submit, ...query } = router.query;
    if (q) {
      query.q = q;
      if (all) query.all = '1';
    }
    router.push({ pathname: router.pathname, query }, undefined, { shallow: true, scroll: false });
  }

  // One search box, two result sets: episodes (archive full-text) and matching
  // shows/books (the ranked list, via the `search` filter). Submit-driven.
  function submitSearch(q, opts) {
    const t = (q || '').trim();
    if (t.length < 2) return;
    const all = !!opts?.all;
    if (t === router.query.q && all === (router.query.all === '1')) return; // already showing this
    setSearchInUrl(t, all);
    track('search', { search_term: t, scoped: !!(pick && !all), specialty: pick ? pick.key : undefined });
  }
  function resetSearch() {
    searchSeq.current += 1; // ignore any search still on its way back
    setEpisodeQuery('');
    setSearch('');
    setEpisodes([]);
    setEpisodeLoading(false);
    setEpisodeSearched(false);
    setSearchAll(false);
    setEpisodeNext(null);
  }
  function clearSearch() {
    if (router.query.q) setSearchInUrl('');
    else resetSearch();
  }

  // Runs the search the address bar describes: on a shared link, after a new
  // search, and on Back/Forward. The specialty is part of the key because a
  // signed-in visitor's specialty arrives just after the page loads.
  useEffect(() => {
    if (!router.isReady) return;
    const q = typeof router.query.q === 'string' ? router.query.q.trim() : '';
    if (q.length < 2) {
      if (lastSearchKey.current) {
        lastSearchKey.current = '';
        resetSearch();
      }
      return;
    }
    const all = router.query.all === '1';
    const key = JSON.stringify([q, all, all ? '' : pick?.tag || '']);
    if (key === lastSearchKey.current) return;
    lastSearchKey.current = key;
    setEpisodeQuery(q);
    setSearch(q);
    setExpandedId(null);
    searchEpisodes(q, { all });
  }, [router.isReady, router.query.q, router.query.all, pick?.tag]);

  const displayResources = resources.length > 0 ? resources : DEMO_RESOURCES;
  const isDemo = resources.length === 0 && !loading;

  // Everything the home page actually lists/searches/filters — excludes the
  // temporarily-hidden categories above (see HIDDEN_HOME_TYPES).
  const homeResources = displayResources.filter(r => !HIDDEN_HOME_TYPES.has(r.fields?.Type || ''));

  const filtered = homeResources.filter(r => {
    const f = r.fields;
    const catTypes = activeCategory && activeCategory !== 'All' ? CATEGORIES.find(c => c.label === activeCategory)?.types : null;
    const matchCat = !catTypes || catTypes.some(t => (f.Type||'') === t);
    const matchSpecialty = !activeSpecialty || (Array.isArray(f.Specialty) ? f.Specialty.some(s => (s.name||s) === activeSpecialty) : (f.Specialty||'') === activeSpecialty);
    const matchTopic = !activeTopic || (Array.isArray(f.Topic) ? f.Topic.includes(activeTopic) : (f.Topic||'') === activeTopic);
    const searchTerms = search.toLowerCase().trim().split(/\s+/);
    const searchHaystack = [f.Name, f.Description, f.Type, f['Host or Author']].filter(Boolean).join(' ').toLowerCase();
    const matchSearch = !search || searchTerms.every(term => searchHaystack.includes(term));
    return matchCat && matchSpecialty && matchTopic && matchSearch;
  });

  const hlTerms = search ? search.toLowerCase().trim().split(/\s+/).filter(Boolean) : [];

  const typeGroups = VISIBLE_CATEGORIES.map(cat => ({
    label: cat.label,
    types: cat.types,
    items: [...homeResources]
      .filter(r => cat.types.includes(r.fields.Type||''))
      .sort((a,b) => (b.fields['Final Score']||0) - (a.fields['Final Score']||0))
      .slice(0, 4),
  })).filter(g => g.items.length > 0);

  const anyFilterActive = !!(activeCategory || activeSpecialty || activeTopic || search);
  // Admin "Preview as" (?as=logged_out|logged_in) overrides which audience's
  // published layout renders, so an admin can see either home without re-auth.
  const asOverride = (router.query.as === 'logged_out' || router.query.as === 'logged_in') ? router.query.as : null;
  const previewDraft = router.query.preview === 'draft';
  const previewAudience = asOverride || (user ? 'logged_in' : 'logged_out');
  const effectiveLayout = resolveLayout(homeLayout, previewAudience);
  // Mobile home gutters step down as you scroll: the top of the page gets a
  // roomier 16px, then everything from the "What's New in Dentistry" feed
  // onward tightens to 7px. Done as a 7px baseline on the outer wrapper plus
  // 9px of extra side padding on the top zone (top chrome + any blocks that
  // sit above whats_new, e.g. The Essentials for logged-out visitors).
  const whatsNewIdx = effectiveLayout.findIndex(item => item.key === 'whats_new');
  const TOP_ZONE_PAD = isMobile ? '0 9px' : 0; // brings 7px baseline up to 16px

  // Proof line under the headline (real resources only, never the demo rows).
  const countType = t => resources.filter(r => r.fields?.Type === t).length;
  const podcastCount = countType('Podcast');
  const ytCount = countType('YouTube');
  const bookCount = countType('Book');

  // The single search field. A plain render function (not a component) so the
  // input keeps focus across re-renders; used in the hero and in filter mode.
  function renderSearchField({ inHero }) {
    const n = episodeCount ? episodeCount.toLocaleString() : '40,000';
    return (
      <form role="search" onSubmit={e => { e.preventDefault(); submitSearch(episodeQuery); }}
        style={{ display:'flex', alignItems:'center', gap:10, background:'#fff', border:`1px solid #d9d5c9`, borderRadius:12, padding:'0 6px 0 14px', height: inHero ? 50 : 48, boxShadow:'0 1px 4px rgba(0,0,0,0.06)', maxWidth: inHero ? 560 : 'none' }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={MUTED} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>
        </svg>
        <input aria-label="Search episodes, shows and books" value={episodeQuery} onChange={e => setEpisodeQuery(e.target.value)}
          placeholder={isMobile ? `Search ${n} episodes…` : `Search ${n} episodes… try "tax strategies"`}
          style={{ border:'none', background:'transparent', fontSize:16, color:'#111', outline:'none', flex:1, minWidth:0, height:44, fontFamily:FONT_BODY }} />
        {(episodeQuery || search) && (
          <button type="button" onClick={clearSearch} aria-label="Clear search"
            style={{ border:'none', background:'none', cursor:'pointer', color:MUTED, fontSize:20, padding:'0 4px', lineHeight:1 }}>×</button>
        )}
        <button type="submit"
          style={{ height:38, padding:'0 16px', borderRadius:8, background:GREEN, color:'#fff', border:'none', cursor:'pointer', fontFamily:FONT_BODY, fontWeight:700, fontSize:13, whiteSpace:'nowrap' }}>
          Search
        </button>
      </form>
    );
  }

  const sorted = [...homeResources].sort((a,b) => (b.fields['Final Score']||0)-(a.fields['Final Score']||0));
  const trending = sorted.slice(0,4);

  const sevenDaysAgo = new Date(Date.now() - 7*24*60*60*1000);
  const recentlyAdded = [...homeResources]
    .filter(r => r.fields.createdAt && new Date(r.fields.createdAt) > sevenDaysAgo)
    .sort((a,b) => new Date(b.fields.createdAt) - new Date(a.fields.createdAt))
    .slice(0,4);

  // Editor's Picks — Andrei's hand-picked features. Each needs the checkbox and a
  // blurb. Ordered by the "Editor's Pick Order" field (lower shows first); picks
  // without an order fall to the back, broken by Final Score.
  const editorsPicks = [...homeResources]
    .filter(r => r.fields["Editor's Pick"] && (r.fields["Editor's Pick Blurb"] || '').trim())
    .sort((a, b) => {
      const ao = a.fields["Editor's Pick Order"], bo = b.fields["Editor's Pick Order"];
      if (ao != null && bo != null && ao !== bo) return ao - bo;
      if (ao != null && bo == null) return -1;
      if (ao == null && bo != null) return 1;
      return (b.fields['Final Score'] || 0) - (a.fields['Final Score'] || 0);
    });

  const essentials = [...homeResources]
    .filter(r => r.fields['Essential'])
    .sort((a, b) => {
      const ao = a.fields['Essential Order'], bo = b.fields['Essential Order'];
      if (ao != null && bo != null && ao !== bo) return ao - bo;
      if (ao != null && bo == null) return -1;
      if (ao == null && bo != null) return 1;
      return (b.fields['Final Score'] || 0) - (a.fields['Final Score'] || 0);
    });

  const top2 = filtered.slice(0,2);
  const ranked = filtered.slice(0, visibleCount);

  const totalResources = displayResources.length;
  const totalCategories = CATEGORIES.length;

  // Renders one home-page block by key. The JSX per block is unchanged from
  // before — this just organizes it so the layout array (default or, later,
  // admin-composed) drives order + visibility. Blocks self-guard on `user`.
  function renderHomeBlock(key, settings = {}) {
    switch (key) {
      case 'ce_badge':
        return user ? <CEHoursBadge isMobile={isMobile} /> : null;
      case 'recommended':
        return <RecommendedForYou episodes={recommendedEpisodes} profile={profile} isMobile={isMobile} heading={blockHeading('recommended', settings)} />;
      case 'personal':
        return user ? <PersonalFeed isMobile={isMobile} counts={settings.counts || null} ready={homeLayoutLoaded} /> : null;
      case 'essentials':
        return essentials.length > 0 ? (
          <EssentialsSection items={essentials} isMobile={isMobile} heading={blockHeading('essentials', settings)} onOpen={(id) => router.push(`/resource/${id}`)} onSignInRequired={() => setShowSignIn(true)} />
        ) : null;
      case 'bookmarks':
        return user ? <BookmarkFeed isMobile={isMobile} heading={blockHeading('bookmarks', settings)} /> : null;
      case 'recently_listened':
        return <RecentlyListened isMobile={isMobile} heading={blockHeading('recently_listened', settings)} />;
      case 'books':
        return user ? <BooksForYou resources={resources} isMobile={isMobile} heading={blockHeading('books', settings)} /> : null;
      case 'whats_new':
        // While the feed loads, hold its space with a faint placeholder: without
        // it, the sections below (e.g. the Pinboard) render in the first screen
        // and then get shoved ~3000px down when this + Discover arrive — that
        // jump was the remaining desktop layout shift. Height via CSS class
        // (screen width), not isMobile, so it's right on the first paint.
        if (!spotlightLoaded) return <div className="tdc-ph-whatsnew" aria-hidden="true" style={{ marginBottom:52, background:'rgba(255,255,255,0.55)', borderRadius:12, border:`1px solid ${BORDER}` }} />;
        return (spotlight.podcasts.length > 0 || spotlight.videos.length > 0) ? (
          <div style={{ marginBottom:52, background:'rgba(255,255,255,0.55)', borderRadius:12, padding: isMobile ? '16px 10px 6px' : '28px 28px 10px', border:`1px solid ${BORDER}`, boxShadow:'0 1px 6px rgba(0,0,0,0.04)' }}>
            <div style={{ display:'flex', alignItems:'baseline', gap:12, marginBottom:24, paddingBottom:14, borderBottom:`2px solid #111` }}>
              <div style={{ fontSize:17, fontWeight:700, color:'#111', fontFamily:FONT_DISPLAY, letterSpacing:-0.4 }}>{blockHeading('whats_new', settings)}</div>
              <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, fontWeight:600, display:'flex', alignItems:'center', gap:5 }}>
                <span style={{ display:'inline-block', width:7, height:7, borderRadius:'50%', background:'#e53e3e', animation:'livePulse 1.4s ease-in-out infinite' }} />
                Live from the feeds
                <style>{`@keyframes livePulse { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:0.3;transform:scale(0.7)} } @media (prefers-reduced-motion: reduce) { [style*=livePulse] { animation: none !important; } }`}</style>
              </div>
            </div>
            {/* Both sub-rows scroll like the other carousels; the box + labels stay. */}
            {spotlight.podcasts.length > 0 && (
              <div style={{ marginBottom:8 }}>
                <div style={{ fontSize:12, letterSpacing:'0.10em', textTransform:'uppercase', color:GREEN, fontWeight:600, marginBottom:12 }}>Latest Podcast Episodes</div>
                <Carousel items={spotlight.podcasts} isMobile={isMobile} renderItem={item => <SpotlightCard item={item} compact />} />
              </div>
            )}
            {spotlight.videos.length > 0 && (
              <div>
                <div style={{ fontSize:12, letterSpacing:'0.10em', textTransform:'uppercase', color:'#e52d27', fontWeight:600, marginBottom:12 }}>Latest Videos</div>
                <Carousel items={spotlight.videos} isMobile={isMobile} renderItem={item => <SpotlightCard item={item} compact />} />
              </div>
            )}
          </div>
        ) : null;
      case 'discover':
        return <DiscoverFeed isMobile={isMobile} signedIn={!!user} onSignInRequired={() => setShowSignIn(true)} hidden={settings.hidden || []} counts={settings.counts || null} ready={homeLayoutLoaded} pin={pick ? { tag: pick.tag, kind: pick.kind } : null} />;
      case 'pinboard':
        return <Pinboard resources={resources} isMobile={isMobile} />;
      case 'featured':
        return user ? (
          <>
            <FeaturedCards section="Podcasts"    title="Featured Podcasts"          subtitle="Editor's picks" isMobile={isMobile} />
            <FeaturedBooks isMobile={isMobile} />
            <FeaturedCards section="YouTube"     title="Featured YouTube Channels"  subtitle="Editor's picks" isMobile={isMobile} />
            {!HIDDEN_HOME_CATEGORIES.includes('CE Courses') && (
              <FeaturedCards section="CE Courses"  title="Featured CE Courses"        subtitle="Editor's picks" isMobile={isMobile} />
            )}
            {!HIDDEN_HOME_CATEGORIES.includes('Coaching') && (
              <FeaturedCards section="Coaching"    title="Featured Coaching Programs"  subtitle="Editor's picks" isMobile={isMobile} />
            )}
            {!HIDDEN_HOME_CATEGORIES.includes('Communities') && (
              <FeaturedCards section="Communities" title="Featured Communities"       subtitle="Editor's picks" isMobile={isMobile} />
            )}
          </>
        ) : null;
      case 'new_this_week':
        return recentlyAdded.length > 0 ? (
          <div style={{ marginBottom:48 }}>
            <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, fontWeight:600, marginBottom:18 }}>{blockHeading('new_this_week', settings)}</div>
            <div style={{ borderTop:`1px solid ${BORDER}` }}>
              {recentlyAdded.map(r => (
                <div key={r.id} onClick={() => router.push(`/resource/${r.id}`)}
                  style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 0', borderBottom:`0.5px solid ${BORDER}`, cursor:'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
                  onMouseLeave={e => e.currentTarget.style.background='transparent'}>
                  <Logo name={r.fields.Name} size={36} images={resourceImages(r.fields)} />
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:14, fontWeight:500, color:'#111', marginBottom:2 }}>{r.fields.Name}<NewBadge /></div>
                    <div style={{ fontSize:11, color:MUTED }}>
                      <span style={{ color:GREEN, fontWeight:500, fontSize:10, textTransform:'uppercase', letterSpacing:'0.06em' }}>{r.fields.Type}</span>
                      {r.fields['Host or Author'] ? <span> · {r.fields['Host or Author']}</span> : ''}
                    </div>
                  </div>
                  <div style={{ fontSize:12, color:'#ccc', whiteSpace:'nowrap' }}>{r.fields.createdAt}</div>
                  <ScoreBadge score={(r.fields['Final Score']||0).toFixed(1)} fields={r.fields} />
                  <BookmarkButton resourceId={r.id} onSignInRequired={() => setShowSignIn(true)} />
                </div>
              ))}
            </div>
          </div>
        ) : null;
      default:
        return null;
    }
  }

  return (
    <>
    {/* Above-the-fold phone/desktop layout is chosen by CSS (screen width) BEFORE
        first paint, not by the isMobile state — that state starts as "mobile"
        until JS runs, which made desktop visitors see the phone layout snap to
        desktop (~0.45 layout shift; Speed Insights CLS 0.14). Keep these in sync
        with the 640px isMobile breakpoint. Below-the-fold sections still use isMobile. */}
    <style dangerouslySetInnerHTML={{ __html: HOME_ABOVE_FOLD_CSS }} />
    <Head>
      <title>The Dental Commute — Dentistry, Ranked & Curated</title>
      <meta name="description" content="Dental podcasts, YouTube channels, and books, scored, ranked, and curated for dental professionals." />
      <meta name="robots" content="index, follow" />
      <link rel="canonical" href="https://thedentalcommute.com" />

      {/* Open Graph */}
      <meta property="og:type" content="website" />
      <meta property="og:url" content="https://thedentalcommute.com" />
      <meta property="og:title" content="The Dental Commute — Dentistry, Ranked & Curated" />
      <meta property="og:description" content="Dental podcasts, YouTube channels, and books, scored, ranked, and curated for dental professionals." />
      <meta property="og:image" content="https://thedentalcommute.com/og-image.jpg" />
      <meta property="og:site_name" content="The Dental Commute" />

      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content="The Dental Commute — Dentistry, Ranked & Curated" />
      <meta name="twitter:description" content="Dental podcasts, YouTube channels, and books, scored, ranked, and curated for dental professionals." />
      <meta name="twitter:image" content="https://thedentalcommute.com/og-image.jpg" />

      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="apple-touch-icon" href="/logo.png" />
      {initialFeatured?.episode?.image && <link rel="preload" as="image" href={thumb(initialFeatured.episode.image, 384)} fetchPriority="high" />}

      {/* JSON-LD structured data */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": "The Dental Commute",
        "url": "https://thedentalcommute.com",
        "description": "Dental podcasts, YouTube channels, and books, scored, ranked, and curated for dental professionals.",
        "publisher": {
          "@type": "Organization",
          "name": "The Dental Commute",
          "logo": { "@type": "ImageObject", "url": "https://thedentalcommute.com/og-image.jpg" }
        }
      })}} />
    </Head>
    <div style={{ background:'#f5f2eb', minHeight:'100vh', fontFamily:FONT_BODY }}>

      {/* Draft-preview banner — only when an admin opens ?preview=draft from the
          Home Layout composer. Signals this is an unpublished preview, not live. */}
      {previewDraft && (
        <div style={{ background:'#b45309', color:'#fff', fontFamily:FONT_BODY, fontSize:13, fontWeight:600, textAlign:'center', padding:'8px 16px', lineHeight:1.4 }}>
          Draft preview — {previewAudience === 'logged_out' ? 'signed-out' : 'signed-in'} home. These are unpublished changes and are not live. Publish in the Home Layout tab to go live.
        </div>
      )}

      {/* Fallback-data banner — the resource fetch failed/returned empty, so the
          page is showing placeholder sample rows (DEMO_RESOURCES). Never let those
          read as real rankings: label them clearly. */}
      {isDemo && (
        <div style={{ background:'#9b1c1c', color:'#fff', fontFamily:FONT_BODY, fontSize:13, fontWeight:600, textAlign:'center', padding:'8px 16px', lineHeight:1.4 }}>
          Showing sample data — live rankings are temporarily unavailable. Scores below are placeholders, not real ratings. Please refresh in a moment.
        </div>
      )}

      {/* Nav bar — sticky on desktop; on mobile it scrolls away with the page (relative, not static, so its z-index actually lifts the dropdown above the hero). Logo bursts down on mobile. */}
      <div className="tdc-nav" style={{ top:0, zIndex:100, background:'rgba(245,242,235,0.97)', backdropFilter:'blur(6px)', WebkitBackdropFilter:'blur(6px)', borderBottom:`1px solid ${BORDER}`, overflow:'visible' }}>
        <div style={{ height:3, background:GREEN }} />
        <div className="tdc-nav-in" style={{ maxWidth:1140, margin:'0 auto', display:'flex', alignItems:'center', justifyContent:'space-between', height:56, position:'relative', overflow:'visible' }}>
          {/* Nav logo — round mark + wordmark on mobile, wide crop on desktop */}
          <a href="/" className="tdc-navlogo" style={{ display:'flex', alignItems:'center', gap:9, textDecoration:'none', flexShrink:0, color:'#111', minWidth:0 }}>
            <span className="tdc-mob">
              <img src="/logo-96.png" alt="" width={34} height={34} style={{ height:34, width:34, borderRadius:'50%', flexShrink:0 }} />
              <span style={{ fontFamily:FONT_DISPLAY, fontWeight:700, fontSize:15, letterSpacing:-0.2, whiteSpace:'nowrap' }}>The Dental Commute</span>
            </span>
            <span className="tdc-desk"><img src="/wide-logo.png" alt="The Dental Commute" style={{ height:90, width:'auto', marginTop:-23, marginBottom:-23 }} /></span>
          </a>
          {/* Right-side nav links. Submit is a quiet text link: the only green
              button in the first screen should be Play. */}
          <div className="tdc-navlinks" style={{ display:'flex', alignItems:'center' }}>
            <span className="tdc-desk"><Link href="/about" style={{ fontSize:13, color:'#555', textDecoration:'none', fontFamily:FONT_BODY, fontWeight:500, flexShrink:0 }}>About</Link></span>
            <button onClick={openSubmitModal} className="tdc-submit" style={{ fontSize:13, background:'none', color:'#555', border:'none', cursor:'pointer', fontFamily:FONT_BODY, fontWeight:500, whiteSpace:'nowrap', flexShrink:0, padding:0 }}>
              <span className="tdc-mob">Submit</span><span className="tdc-desk">Submit a resource</span>
            </button>
            {user && (
              <span className="tdc-desk"><Link href="/saved" style={{ fontSize:13, color:'#777', textDecoration:'none', fontFamily:FONT_BODY, fontWeight:500, display:'flex', alignItems:'center', gap:5, flexShrink:0 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
                {`Saved${bookmarkCount > 0 ? ` (${bookmarkCount})` : ''}`}
              </Link></span>
            )}
            {user ? (
              <div style={{ position:'relative', minWidth:0, flexShrink:1 }}>
                <button
                  title={profile?.full_name || user.email}
                  onClick={() => setShowUserMenu(v => !v)}
                  onBlur={() => setTimeout(() => setShowUserMenu(false), 150)}
                  style={{ fontSize:13, color:'#555', fontFamily:FONT_BODY, background:'none', border:'none', cursor:'pointer', display:'flex', alignItems:'center', gap:8, padding:0, minWidth:0 }}
                >
                  {(profile?.avatar_url || user.user_metadata?.avatar_url) && (
                    <img src={profile?.avatar_url || user.user_metadata?.avatar_url} alt="" style={{ width:26, height:26, borderRadius:'50%', objectFit:'cover', border:`1px solid ${BORDER}`, flexShrink:0 }} />
                  )}
                  <span className="tdc-desk">
                    <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                      {profile?.full_name || (profile?.role ? `${profile.role}` : user.email?.split('@')[0])}
                    </span>
                  </span>
                  {profile?.npi_verified && <span className="tdc-desk"><span style={{ fontSize:10, background:GREEN, color:'#fff', padding:'1px 6px', borderRadius:10, marginLeft:6, fontWeight:600, flexShrink:0 }}>✓ Verified</span></span>}
                  <span style={{ fontSize:10, color:'#ccc', marginLeft:2, flexShrink:0 }}>▾</span>
                </button>
                {showUserMenu && (
                  <div style={{ position:'absolute', top:'calc(100% + 10px)', right:0, background:'#fff', border:`1px solid ${BORDER}`, borderRadius:8, boxShadow:'0 4px 20px rgba(0,0,0,0.08)', minWidth:150, zIndex:200, overflow:'hidden' }}>
                    <Link href="/my-listening" style={{ display:'block', padding:'11px 16px', fontSize:13, color:'#333', textDecoration:'none', fontFamily:FONT_BODY, borderBottom:`1px solid ${BORDER}` }}
                      onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
                      onMouseLeave={e => e.currentTarget.style.background='#fff'}>
                      🎧 My Listening
                    </Link>
                    {hasClaims && (
                      <Link href="/my-resources" style={{ display:'block', padding:'11px 16px', fontSize:13, color:'#333', textDecoration:'none', fontFamily:FONT_BODY, borderBottom:`1px solid ${BORDER}` }}
                        onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
                        onMouseLeave={e => e.currentTarget.style.background='#fff'}>
                        🎙 My resources
                      </Link>
                    )}
                    <Link href="/profile" style={{ display:'block', padding:'11px 16px', fontSize:13, color:'#333', textDecoration:'none', fontFamily:FONT_BODY, borderBottom:`1px solid ${BORDER}` }}
                      onMouseEnter={e => e.currentTarget.style.background='#faf9f6'}
                      onMouseLeave={e => e.currentTarget.style.background='#fff'}>
                      Profile settings
                    </Link>
                    <button
                      onClick={async () => { setShowUserMenu(false); await signOut(); router.push('/'); }}
                      style={{ display:'block', width:'100%', textAlign:'left', padding:'11px 16px', fontSize:13, color:'#c0392b', background:'#fff', border:'none', cursor:'pointer', fontFamily:FONT_BODY }}
                      onMouseEnter={e => e.currentTarget.style.background='#fff5f5'}
                      onMouseLeave={e => e.currentTarget.style.background='#fff'}>
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button onClick={() => setShowSignIn(true)} style={{ fontSize:12, padding:'7px 16px', borderRadius:4, background:'#fff', color:'#555', border:`1px solid ${BORDER}`, cursor:'pointer', fontFamily:FONT_BODY, fontWeight:600, flexShrink:0 }}>
                Sign in
              </button>
            )}
          </div>
        </div>
      </div>

      {/* When a filter is active the hero (which normally reserves mobile top space
          for the down-bursting logo) isn't rendered, so add that top padding here or
          the tab row / search slide under the logo on mobile. (audit frontend #4) */}
      <div className={`tdc-main${anyFilterActive ? ' tdc-filtering' : ''}`} style={{ maxWidth:1140, margin:'0 auto' }}>

        {/* Top zone — roomier 16px mobile gutters (7px baseline + 9px here) */}
        <div className="tdc-topzone">

        {/* ── Hero ─────────────────────────────────────────────────────────
            The first screen plays, it doesn't tell: headline + one line of
            proof, one visible search field, and a playable "Today's commute"
            episode. Layout (two columns vs stacked) is chosen by CSS before
            first paint (see HOME_ABOVE_FOLD_CSS), not by isMobile. */}
        {!anyFilterActive && (
          <div className="tdc-hero tdc-dots" style={{ position:'relative' }}>
            <div className="tdc-hero-grid">
              <div className="tdc-herotext">
                <div className="tdc-eyebrow" style={{ fontSize:12, letterSpacing:'0.14em', textTransform:'uppercase', color:GREEN, marginBottom:12, fontWeight:700 }}>Dental education on the go</div>
                <h1 className="tdc-h1" style={{ fontWeight:900, color:'#111', lineHeight:1.04, margin:'0 0 14px', fontFamily:FONT_DISPLAY }}>
                  Turn every commute<br/>into a <em style={{ color:GREEN, fontStyle:'italic', fontWeight:700 }}>masterclass.</em>
                </h1>
                <p className="tdc-proof" style={{ color:'#4F4F4A', lineHeight:1.55, margin:'0 0 16px', fontWeight:400, maxWidth:520 }}>
                  <strong style={{ color:'#111', fontWeight:600 }}>{episodeCount ? episodeCount.toLocaleString() : '37,000+'} episodes</strong>
                  {podcastCount ? ` from ${podcastCount} podcasts, ${ytCount} YouTube channels and ${bookCount} books` : ' from dental podcasts, YouTube channels and books'}, ranked and curated for dentists. Free, with a built-in CE log.
                </p>
                {renderSearchField({ inHero: true })}
                <span className="tdc-desk">
                  <div style={{ display:'flex', alignItems:'center', gap:12, marginTop:18, flexWrap:'wrap' }}>
                    <button onClick={featuredPlayback.toggle} disabled={!featured}
                      style={{ height:50, padding:'0 22px', border:'none', borderRadius:10, background: featured ? GREEN : '#9fb8b0', color:'#fff', fontFamily:FONT_BODY, fontWeight:700, fontSize:15, cursor: featured ? 'pointer' : 'default', display:'flex', alignItems:'center', gap:10 }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{featuredPlayback.isPlaying ? <path d="M6 5h4v14H6zM14 5h4v14h-4z"/> : <path d="M7 5v14l12-7z"/>}</svg>
                      {featuredPlayback.isPlaying ? 'Pause' : featuredPlayback.isActive ? 'Resume' : 'Start listening'}
                    </button>
                    <a href="#the-index" style={{ height:50, padding:'0 20px', borderRadius:10, border:`1px solid #d9d5c9`, background:'#fff', color:'#111', fontWeight:600, fontSize:14, display:'flex', alignItems:'center', textDecoration:'none', fontFamily:FONT_BODY }}>
                      See the rankings
                    </a>
                  </div>
                </span>
              </div>
              <div className="tdc-herocard">
                <FeaturedEpisodeCard featured={featured} loaded={featuredLoaded} playback={featuredPlayback} isMobile={isMobile} onSignInRequired={() => setShowSignIn(true)} />
              </div>
            </div>
            <SpecialtyPicker value={pickKey} onChange={setPickKey} style={{ marginTop: 22 }} />
          </div>
        )}

        {/* Fits your commute — 15 / 30 / 45 min episodes from the best shows.
            The brand hook; outside the admin layout, right under the hero. */}
        {!anyFilterActive && !isDemo && resources.length > 0 && (
          <CommuteFilter isMobile={isMobile} pick={pick} />
        )}
        {/* Journal Briefings — our own weekly shows; hidden until one has published. */}
        {!anyFilterActive && !isDemo && <JournalBriefingsRow isMobile={isMobile} />}

        {/* ── Filter / results mode ───────────────────────────────────────
            Reached from a search, a type tab or a chip. Shows the type tabs,
            the same single search field, and the specialty/topic refinements. */}
        {anyFilterActive && (<>
        {/* Category tabs */}
        <div style={{ display:'flex', gap:0, borderBottom:`1px solid ${BORDER}`, marginBottom:16, overflowX:'auto', scrollbarWidth:'none' }}>
          {[{label:'All', key:'All'}, ...VISIBLE_CATEGORIES.map(c => ({label:c.label, key:c.label}))].map(({label, key}) => {
            const isActive = activeCategory === key || (key === 'All' && !activeCategory);
            return (
              <button key={label} onClick={() => selectCategory(key)} className="tdc-tab"
                style={{ background:'none', border:'none', borderBottom: isActive ? `3px solid ${GREEN}` : '3px solid transparent', color: isActive ? '#111' : MUTED, fontWeight: isActive ? 700 : 500, cursor:'pointer', fontFamily:FONT_BODY, whiteSpace:'nowrap', letterSpacing: isActive ? -0.1 : 0, transition:'color 0.15s' }}>
                {label}
              </button>
            );
          })}
        </div>

        {/* Search field */}
        <div style={{ marginBottom:12 }}>
          {renderSearchField({ inHero: false })}
        </div>

        </>)}

        </div>{/* end top zone — remaining sections drop to the 7px baseline */}

        {/* Episode search results */}
        {(episodeLoading || episodeSearched) && (
          <div style={{ marginBottom:48 }}>
            {episodeLoading && (
              <div style={{ padding:'48px 0', textAlign:'center', color:MUTED, fontSize:14 }}>Searching episodes…</div>
            )}
            {!episodeLoading && episodeSearched && episodes.length === 0 && (
              <div style={{ padding:'36px 0', textAlign:'center', color:MUTED, fontSize:14 }}>
                No episodes found for "{search || episodeQuery}". Try a shorter or more general term.
              </div>
            )}
            {!episodeLoading && episodes.length > 0 && (
              <>
                <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, fontWeight:600, marginBottom:4 }}>
                  {episodeNext != null ? `Top ${episodes.length} episodes` : `${episodes.length} episodes found`}
                </div>
                <div style={{ fontSize:12, color:MUTED, marginBottom:18, display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                  <span>Best matches for <span style={{ color:'#111', fontWeight:500 }}>"{search || episodeQuery}"</span>{pick && !searchAll ? ` · ${pick.label.toLowerCase()} episodes ranked first` : ' across all podcasts'}</span>
                </div>
                <div>
                  {episodes.map((ep, i) => (
                    <EpisodeCard key={ep.id || i} ep={ep} />
                  ))}
                </div>
                {episodeNext != null && (
                  <div style={{ textAlign:'center', marginTop:16 }}>
                    <button onClick={loadMoreEpisodes} disabled={episodeMoreLoading}
                      style={{ fontSize:13, fontWeight:600, color:GREEN, background:'#fff', border:`1px solid ${GREEN}`, borderRadius:8, padding:'9px 18px', cursor: episodeMoreLoading ? 'default' : 'pointer', fontFamily:FONT_BODY, opacity: episodeMoreLoading ? 0.6 : 1 }}>
                      {episodeMoreLoading ? 'Loading…' : 'Show more episodes'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Refinements for the ranked list (shows & books) — after the episode
            results so a phone sees results first. */}
        {anyFilterActive && (<>
        {/* Specialty filter pills */}
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', padding:'8px 0 6px', borderBottom:`1px solid ${BORDER}`, marginBottom:0 }}>
          {SPECIALTIES.map(s => ({label:s.label, key:s.value})).map(({label, key}) => {
            const isActive = activeSpecialty === key;
            return (
              <button key={label} onClick={() => selectSpecialty(key)}
                style={{ fontSize:12, padding:'6px 12px', borderRadius:20, border:`1px solid ${isActive ? GREEN : BORDER}`, background: isActive ? GREEN : '#fff', color: isActive ? '#fff' : '#444', cursor:'pointer', fontFamily:FONT_BODY, fontWeight: isActive ? 600:400, whiteSpace:'nowrap', transition:'all 0.15s' }}>
                {label}
              </button>
            );
          })}
        </div>

        {/* Topic filter pills */}
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', padding:'6px 0 12px', borderBottom:`1px solid ${BORDER}`, marginBottom: isMobile ? 20 : 40 }}>
          {TOPICS.map(t => ({label:t, key:t})).map(({label, key}) => {
            const isActive = activeTopic === key;
            return (
              <button key={label} onClick={() => selectTopic(key)}
                style={{ fontSize:12, padding:'6px 12px', borderRadius:20, border:`1px solid ${isActive ? '#6B46C1' : BORDER}`, background: isActive ? '#6B46C1' : '#fff', color: isActive ? '#fff' : '#444', cursor:'pointer', fontFamily:FONT_BODY, fontWeight: isActive ? 600:400, whiteSpace:'nowrap', transition:'all 0.15s' }}>
                {label}
              </button>
            );
          })}
        </div>
        </>)}

        {loading && <div style={{ padding:'80px 0', textAlign:'center', color:'#ccc', fontSize:14 }}>Loading…</div>}

        {!loading && (<>

          {/* HOME PAGE SECTIONS — only show when no filter active */}
          {!anyFilterActive && (<>

            {/* Composed home sections — order + visibility come from the admin
                layout (or DEFAULT_LAYOUT until one is published). Each block's
                JSX lives in renderHomeBlock() above. */}
            {effectiveLayout.map((item, i) => {
              // Blocks above "What's New in Dentistry" stay in the roomy top
              // zone; whats_new and everything after it use the 7px baseline.
              const inTopZone = whatsNewIdx === -1 || i < whatsNewIdx;
              return inTopZone
                ? <div key={item.key} style={{ padding: TOP_ZONE_PAD }}>{renderHomeBlock(item.key, item.settings)}</div>
                : <Fragment key={item.key}>{renderHomeBlock(item.key, item.settings)}</Fragment>;
            })}

            {/* The Index — the ranking closes the page (owner call, 2026-11: the
                home should open with playable episodes, Netflix-style, not a
                list). Still outside the admin-composed layout so it always
                renders; still server-rendered for crawlable resource links. */}
            {!isDemo && resources.length > 0 && (
              <div style={{ padding: TOP_ZONE_PAD }}>
              <TopIndex resources={homeResources} categories={VISIBLE_CATEGORIES} isMobile={isMobile}
            onSeeAll={label => { setActiveCategory(label); setExpandedId(null); track('index_see_all', { tab: label }); }}
            renderLogo={(r, size) => <Logo name={r.fields.Name} size={size} images={resourceImages(r.fields, { before: [ytStats[r.id]?.avatar, podStats[r.id]?.showArt], after: [bookStats[r.id]?.cover] })} />} />
              </div>
            )}


            {/* Divider before full list */}
            <div style={{ height:1, background:BORDER, marginBottom:36 }} />

          </>)}


          {/* Home page: grouped by type */}
          {false && typeGroups.map(({ label, items }) => (
            <div key={label} style={{ marginBottom:48 }}>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14, paddingBottom:12, borderBottom:`2px solid #111` }}>
                <div style={{ fontSize:15, fontWeight:700, color:'#111', fontFamily:FONT_DISPLAY, letterSpacing:-0.3 }}>
                  Top {label}
                </div>
                <span onClick={() => selectCategory(label)}
                  style={{ fontSize:12, color:GREEN, cursor:'pointer', fontWeight:500 }}>
                  See all →
                </span>
              </div>
              <div>
                {items.map((r, i) => {
                  const f = r.fields;
                  const isOpen = expandedId === r.id;
                  const breakdown = [
                    { label:'Expert', value:f['Expert Score'] },
                    { label:'Community', value:f['Community Score'] },
                    { label:'Popularity', value:f['Popularity Score'] },
                    { label:'Recency', value:f['Recency Score'] },
                    { label:'Clinical Depth', value:f['Clinical Depth Score'] },
                  ];
                  const yt   = f.Type === 'YouTube' ? (ytStats[r.id]  || null) : null;
                  const pod  = f.Type === 'Podcast'  ? (podStats[r.id] || null) : null;
                  const book = f.Type === 'Book'     ? (bookStats[r.id]|| null) : null;
                  const logoImages = resourceImages(f, { before: [yt?.avatar, pod?.showArt], after: [book?.cover] });
                  return (
                    <div key={r.id} style={{ borderBottom:`0.5px solid ${BORDER}` }}>
                      <div onClick={() => setExpandedId(isOpen ? null : r.id)}
                        style={{ display:'flex', alignItems:'center', gap:16, padding:'13px 0', cursor:'pointer', background: isOpen ? '#faf9f6' : 'transparent' }}
                        onMouseEnter={e => { if (!isOpen) e.currentTarget.style.background='#f9f9f9'; }}
                        onMouseLeave={e => { if (!isOpen) e.currentTarget.style.background='transparent'; }}
                      >
                        <div style={{ fontSize:11, color: isMobile ? '#888' : '#ccc', minWidth: isMobile ? 14 : 22, textAlign:'right', flexShrink:0, fontWeight:500 }}>{i+1}</div>
                        <Logo name={f.Name} size={40} images={logoImages} />
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:2, minWidth:0 }}>
                            <div style={{ fontSize: isMobile ? 15 : 14, fontWeight:500, color:'#111', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                              <Link href={`/resource/${r.id}`} onClick={e => e.stopPropagation()} style={{ color:'#111', textDecoration:'none' }} onMouseEnter={e => e.currentTarget.style.color=GREEN} onMouseLeave={e => e.currentTarget.style.color='#111'}>
                                <Highlight text={f.Name} terms={hlTerms} />
                              </Link>
                            </div>
                            {f['Community Pick'] && <CommunityPickBadge />}
                          </div>
                          <div style={{ fontSize: isMobile ? 13 : 11, color: isMobile ? '#555' : '#bbb', display:'flex', gap:10, alignItems:'center', flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
                            {f['Host or Author'] && <span style={{ color: isMobile ? '#444' : '#ccc' }}><Highlight text={f['Host or Author']} terms={hlTerms} /></span>}
                            {yt?.subscribers && <span>· {yt.subscribers} subs</span>}
                            {yt?.videos && <span>· {yt.videos} videos</span>}
                          </div>
                          {!isMobile && yt?.latest && (
                            <div style={{ fontSize:11, color:MUTED, marginTop:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                              <span style={{ color:'#e52d27', fontWeight:600, marginRight:4 }}>▶</span>
                              {yt.latest.title}
                              {yt.latest.date && <span style={{ color:'#ccc', marginLeft:6 }}>{yt.latest.date}</span>}
                            </div>
                          )}
                          {!isMobile && pod?.latest && (
                            <div style={{ fontSize:11, color:MUTED, marginTop:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                              <span style={{ color:GREEN, fontWeight:600, marginRight:4 }}>🎙</span>
                              {pod.latest.title}
                              {pod.latest.date && <span style={{ color:'#ccc', marginLeft:6 }}>{pod.latest.date}</span>}
                            </div>
                          )}
                        </div>
                        <div style={{ display:'flex', alignItems:'center', gap:12, flexShrink:0 }}>
                          <ScoreBadge score={((s) => s % 1 === 0 ? s.toString() : s.toFixed(1))(f['Final Score']||0)} fields={f} />
                          <span style={{ fontSize:16, color:'#ccc', lineHeight:1, transform: isOpen ? 'rotate(90deg)':'rotate(0)', transition:'transform 0.2s' }}>›</span>
                        </div>
                      </div>
                      {isOpen && (
                        <div style={{ padding: isMobile ? '0 0 20px 0' : '0 0 20px 38px', background:'#faf9f6' }}>
                          {yt?.recentVideos?.length > 0 && (
                            <div style={{ marginBottom:16 }}>
                              <div style={{ fontSize:10, color:MUTED, fontWeight:600, letterSpacing:'0.1em', textTransform:'uppercase', marginBottom:8 }}>Recent Videos</div>
                              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:8, paddingRight: isMobile ? 0 : 80 }}>
                                {yt.recentVideos.map((v, idx) => (
                                  <a key={idx} href={v.url} target="_blank" rel="noopener noreferrer"
                                    style={{ display:'block', borderRadius:7, overflow:'hidden', position:'relative', textDecoration:'none' }}>
                                    <img loading="lazy" src={v.thumbnail} alt={v.title}
                                      style={{ width:'100%', display:'block', borderRadius:7, aspectRatio:'16/9', objectFit:'cover' }} />
                                    <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
                                      <div style={{ width:32, height:32, background:'rgba(0,0,0,0.65)', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' }}>
                                        <span style={{ color:'#fff', fontSize:12, marginLeft:2 }}>▶</span>
                                      </div>
                                    </div>
                                    <div style={{ position:'absolute', bottom:0, left:0, right:0, background:'linear-gradient(transparent, rgba(0,0,0,0.75))', padding:'18px 8px 6px', borderRadius:'0 0 7px 7px' }}>
                                      {idx === 0 && <div style={{ fontSize:9, color:GREEN, fontWeight:700, letterSpacing:'0.05em', textTransform:'uppercase', marginBottom:2 }}>New</div>}
                                      <div style={{ fontSize:10, color:'#fff', fontWeight:500, lineHeight:1.3,
                                        display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{v.title}</div>
                                      {v.date && <div style={{ fontSize:9, color:'rgba(255,255,255,0.6)', marginTop:2 }}>{v.date}</div>}
                                    </div>
                                  </a>
                                ))}
                              </div>
                            </div>
                          )}
                          {pod?.episodes?.length > 0 && (
                            <div style={{ marginBottom:16 }}>
                              <div style={{ fontSize:10, color:MUTED, fontWeight:600, letterSpacing:'0.1em', textTransform:'uppercase', marginBottom:8 }}>Recent Episodes</div>
                              <div style={{ display:'flex', flexDirection:'column', gap:6, paddingRight: isMobile ? 0 : 80 }}>
                                {pod.episodes.map((ep, idx) => (
                                  <ExpandedEpisodeRow
                                    key={idx}
                                    ep={ep}
                                    showName={f.Name}
                                    showResourceId={r.id}
                                    showArt={pod?.showArt}
                                    isFirst={idx === 0}
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                          <div style={{ display:'flex', gap:32, flexDirection: isMobile ? 'column' : 'row' }}>
                            <div style={{ flex:1 }}>
                              {book?.cover && (
                                <img loading="lazy" src={thumb(book.cover, 256)} alt={f.Name}
                                  style={{ float:'right', width:80, borderRadius:4, boxShadow:'0 4px 16px rgba(0,0,0,0.15)', marginLeft:16, marginBottom:8 }} />
                              )}
                              {(book?.description || f.Description) && (
                                <p style={{ fontSize:13, color:'#444', lineHeight:1.65, margin:'0 0 10px' }}>
                                  {book?.description || f.Description}
                                </p>
                              )}
                              {book && (book.pages || book.year || book.publisher) && (
                                <div style={{ display:'flex', gap:16, marginBottom:14, flexWrap:'wrap' }}>
                                  {book.year      && <span style={{ fontSize:11, color:'#888' }}>📅 {book.year}</span>}
                                  {book.pages     && <span style={{ fontSize:11, color:'#888' }}>📄 {book.pages} pages</span>}
                                  {book.publisher && <span style={{ fontSize:11, color:'#888' }}>🏢 {book.publisher}</span>}
                                </div>
                              )}
                              <div style={{ display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
                                {f.Type === 'Book' ? (() => {
                                  const q = encodeURIComponent(`${f.Name} ${f['Host or Author'] || ''}`);
                                  return [
                                    { label:'Amazon', url:`https://www.amazon.com/s?k=${q}&i=stripbooks` },
                                    { label:'Goodreads', url:`https://www.goodreads.com/search?query=${q}` },
                                  ].map(link => (
                                    <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer"
                                      style={{ fontSize:12, fontWeight:500, color:'#555', textDecoration:'none', border:`1px solid ${BORDER}`, padding:'5px 12px', borderRadius:4, fontFamily:FONT_BODY, background:'#fff' }}
                                      onMouseEnter={e => { e.currentTarget.style.borderColor=GREEN; e.currentTarget.style.color=GREEN; }}
                                      onMouseLeave={e => { e.currentTarget.style.borderColor=BORDER; e.currentTarget.style.color='#555'; }}>
                                      {link.label}
                                    </a>
                                  ));
                                })() : f.URL && (
                                  <a href={f.URL} target="_blank" rel="noopener noreferrer"
                                    style={{ fontSize:12, fontWeight:600, color:GREEN, textDecoration:'none', display:'inline-flex', alignItems:'center', gap:5, border:`1px solid ${GREEN}`, padding:'6px 14px', borderRadius:4, fontFamily:FONT_BODY }}>
                                    Visit resource →
                                  </a>
                                )}
                                <VoteButtons resourceId={r.id} />
                              </div>
                            </div>
                            <div style={{ width: isMobile ? '100%' : 180, flexShrink:0, paddingRight: isMobile ? 0 : 16 }}>
                              <div style={{ fontSize:10, letterSpacing:'0.1em', textTransform:'uppercase', color:'#888', fontWeight:600, marginBottom:10 }}>Score breakdown</div>
                              {breakdown.map(b => (
                                <div key={b.label} style={{ marginBottom:8 }}>
                                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:3 }}>
                                    <span style={{ fontSize:11, color:'#666' }}>{b.label}</span>
                                    <span style={{ fontSize:11, fontWeight:600, color: b.value != null ? GREEN : '#ddd' }}>{b.value ?? '—'}</span>
                                  </div>
                                  <div style={{ height:3, background:'#ddd', borderRadius:2 }}>
                                    <div style={{ height:3, width: b.value ? `${Math.min((b.value > 10 ? b.value : b.value*10), 100)}%` : '0%', background:GREEN, borderRadius:2, transition:'width 0.4s' }} />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                          <CommunitySection resourceId={r.id} onSignInRequired={() => setShowSignIn(true)} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Ranked list — shown when any filter active */}
          {anyFilterActive && ranked.length > 0 && (
            <div style={{ marginBottom:44, background:'rgba(255,255,255,0.35)', borderRadius:12, padding: isMobile ? '16px 10px 16px' : '28px 28px 24px', border:`1px solid ${BORDER}`, boxShadow:'0 1px 6px rgba(0,0,0,0.04)' }}>
              <div style={{ fontSize:10, letterSpacing:'0.12em', textTransform:'uppercase', color:MUTED, marginBottom:4, fontWeight:600 }}>
                {search ? `Shows & books matching "${search}" · ` : ''}{filtered.length} {activeCategory && activeCategory !== 'All' ? `${activeCategory}` : 'resources'}{activeSpecialty ? ` · ${activeSpecialty}` : ''}{activeTopic ? ` · ${activeTopic}` : ''} — ranked
              </div>
              <div>
                {ranked.map((r, i) => {
                  const f = r.fields;
                  const yt   = f.Type === 'YouTube' ? (ytStats[r.id]  || null) : null;
                  const pod  = f.Type === 'Podcast'  ? (podStats[r.id] || null) : null;
                  const book = f.Type === 'Book'     ? (bookStats[r.id]|| null) : null;
                  const logoImages2 = resourceImages(f, { before: [yt?.avatar, pod?.showArt], after: [book?.cover] });
                  return (
                    <div key={r.id}
                      onClick={() => router.push(`/resource/${r.id}`)}
                      style={{ display:'flex', alignItems:'center', gap:16, padding:'13px 0', borderBottom:`0.5px solid ${BORDER}`, cursor:'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background='#f9f9f9'}
                      onMouseLeave={e => e.currentTarget.style.background='transparent'}
                    >
                      <div style={{ fontSize:11, color: isMobile ? '#888' : '#ccc', minWidth: isMobile ? 14 : 22, textAlign:'right', flexShrink:0, fontWeight:500 }}>{i+1}</div>
                      <Logo name={f.Name} size={40} images={logoImages2} />
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:2, minWidth:0 }}>
                          <div style={{ fontSize: isMobile ? 15 : 14, fontWeight:500, color:'#111', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                            <Highlight text={f.Name} terms={hlTerms} />
                          </div>
                          {f['Community Pick'] && <CommunityPickBadge />}
                        </div>
                        <div style={{ fontSize: isMobile ? 13 : 11, color: isMobile ? '#666' : '#bbb', display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                          <span style={{ color:GREEN, fontWeight:500, fontSize:10, textTransform:'uppercase', letterSpacing:'0.06em' }}>{f.Type}</span>
                          {f['Host or Author'] && <span style={{ color: isMobile ? '#777' : '#ccc' }}>· <Highlight text={f['Host or Author']} terms={hlTerms} /></span>}
                          {yt?.subscribers && <span>· {yt.subscribers} subs</span>}
                          {yt?.videos && <span>· {yt.videos} videos</span>}
                        </div>
                        {!isMobile && yt?.latest && (
                          <div style={{ fontSize:11, color:MUTED, marginTop:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                            <span style={{ color:'#e52d27', fontWeight:600, marginRight:4 }}>▶</span>
                            {yt.latest.title}
                            {yt.latest.date && <span style={{ color:'#ccc', marginLeft:6 }}>{yt.latest.date}</span>}
                          </div>
                        )}
                        {!isMobile && pod?.latest && (
                          <div style={{ fontSize:11, color:MUTED, marginTop:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                            <span style={{ color:GREEN, fontWeight:600, marginRight:4 }}>🎙</span>
                            {pod.latest.title}
                            {pod.latest.date && <span style={{ color:'#ccc', marginLeft:6 }}>{pod.latest.date}</span>}
                          </div>
                        )}
                      </div>
                      <ScoreBadge score={((s) => s % 1 === 0 ? s.toString() : s.toFixed(1))(f['Final Score']||0)} fields={f} />
                      <BookmarkButton resourceId={r.id} onSignInRequired={() => setShowSignIn(true)} />
                    </div>
                  );
                })}
              </div>
              {filtered.length > ranked.length && (
                <div style={{ textAlign:'center', marginTop:20 }}>
                  <button onClick={() => setVisibleCount(c => c + RANKED_PAGE)}
                    style={{ fontSize:13, color:GREEN, fontWeight:500, border:`1px solid ${GREEN}`, padding:'9px 22px', borderRadius:4, fontFamily:FONT_BODY, background:'transparent', cursor:'pointer' }}>
                    Show more ({filtered.length - ranked.length} more)
                  </button>
                </div>
              )}
            </div>
          )}

          {anyFilterActive && ranked.length === 0 && !episodeLoading && episodes.length === 0 && (
            <div style={{ padding:'80px 0', textAlign:'center' }}>
              <div style={{ fontSize:15, color:MUTED, marginBottom:12 }}>Nothing here yet.</div>
              <button onClick={openSubmitModal}
                style={{ fontSize:13, color:GREEN, fontWeight:500, textDecoration:'none', border:`1px solid ${GREEN}`, padding:'8px 18px', borderRadius:4, fontFamily:FONT_BODY, background:'transparent', cursor:'pointer' }}>
                Suggest one →
              </button>
            </div>
          )}

        </>)}
      </div>

      {/* Submission modal */}
      {submitOpen && (
        <div onClick={() => setSubmitOpen(false)} style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.45)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
          <div {...submitDialog.props} onClick={e => e.stopPropagation()} style={{ outline:'none', background:'#fff', borderRadius:10, padding:36, maxWidth:480, width:'100%', boxShadow:'0 8px 40px rgba(0,0,0,0.18)', fontFamily:FONT_BODY }}>

            {submitState === 'success' ? (
              <div style={{ textAlign:'center', padding:'12px 0' }}>
                <div style={{ fontSize:36, marginBottom:16 }}>✓</div>
                <div style={{ fontSize:18, fontWeight:700, color:GREEN, marginBottom:8 }}>Thanks for the suggestion!</div>
                <div style={{ fontSize:14, color:'#666', marginBottom:6 }}>
                  We found <strong>{submitResult?.name}</strong> and added it to our review queue. If approved, it will appear on the site shortly.
                </div>
                <button onClick={() => setSubmitOpen(false)} style={{ marginTop:20, padding:'10px 28px', background:GREEN, color:'#fff', border:'none', borderRadius:5, fontSize:13, fontWeight:600, cursor:'pointer', fontFamily:FONT_BODY }}>
                  Close
                </button>
              </div>
            ) : (
              <>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:20 }}>
                  <div>
                    <div style={{ fontSize:18, fontWeight:700, color:'#1a1a1a', marginBottom:4 }}>Suggest a resource</div>
                    <div style={{ fontSize:13, color:'#888' }}>Paste a URL and our AI will do the rest.</div>
                  </div>
                  <button onClick={() => setSubmitOpen(false)} style={{ background:'none', border:'none', fontSize:20, color:MUTED, cursor:'pointer', padding:0, lineHeight:1 }}>×</button>
                </div>

                <form onSubmit={handleSubmit}>
                  <label style={{ display:'block', fontSize:12, fontWeight:600, color:'#555', marginBottom:6, letterSpacing:'0.05em', textTransform:'uppercase' }}>Resource URL</label>
                  <input
                    type="url"
                    required
                    placeholder="https://..."
                    value={submitUrl}
                    onChange={e => setSubmitUrl(e.target.value)}
                    disabled={submitState === 'loading'}
                    style={{ width:'100%', boxSizing:'border-box', padding:'10px 12px', border:'1px solid #ddd', borderRadius:5, fontSize:14, fontFamily:FONT_BODY, marginBottom:16, outline:'none' }}
                  />
                  <label style={{ display:'block', fontSize:12, fontWeight:600, color:'#555', marginBottom:6, letterSpacing:'0.05em', textTransform:'uppercase' }}>Your email <span style={{ fontWeight:400, textTransform:'none', letterSpacing:0, color:MUTED }}>(optional, never shown)</span></label>
                  <input
                    type="email"
                    placeholder="So we can tell you when it's listed"
                    value={submitEmail}
                    onChange={e => setSubmitEmail(e.target.value)}
                    disabled={submitState === 'loading'}
                    style={{ width:'100%', boxSizing:'border-box', padding:'10px 12px', border:'1px solid #ddd', borderRadius:5, fontSize:14, fontFamily:FONT_BODY, marginBottom:16, outline:'none' }}
                  />

                  <div id="ts-widget" style={{ marginBottom:16 }} />

                  {submitError && (
                    <div style={{ fontSize:13, color:'#c0392b', marginBottom:12, padding:'8px 12px', background:'#fdf2f2', borderRadius:4 }}>
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitState === 'loading'}
                    style={{ width:'100%', padding:'11px', background: submitState === 'loading' ? '#aaa' : GREEN, color:'#fff', border:'none', borderRadius:5, fontSize:14, fontWeight:600, cursor: submitState === 'loading' ? 'not-allowed' : 'pointer', fontFamily:FONT_BODY, letterSpacing:0.2 }}>
                    {submitState === 'loading' ? 'Analyzing resource…' : 'Submit for review'}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

    </div>


    {showSignIn && <SignInModal onClose={() => setShowSignIn(false)} />}
    {showOnboarding && <OnboardingModal onClose={() => setShowOnboarding(false)} />}
      <Footer />
    </>
  );
}

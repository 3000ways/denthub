import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { usePlayer } from '../lib/player-context';
import { thumb } from '../lib/image-ladder';

const FONT_DISPLAY = "'Playfair Display', Georgia, serif";
const GREEN  = '#0F6E56';
const BORDER = '#e8e8e8';
const MUTED  = '#6f6f6a';

// Vertical episode/video card (square artwork on top, text below). Used in the
// "What's New in Dentistry" spotlight and in the home-page discovery carousels.
// Extracted from pages/index.js so both surfaces render episodes identically.
//
// `item` shape: { type:'podcast'|'video', show, resourceId, episodeId?, title, url,
//                 image, date, description, guid }
// With an `episodeId` the card body opens the episode page (Save / Pin / Share /
// Report live there — QA F6) and the show name opens the show; without one the
// whole body opens the show, as before.
export function SpotlightCard({ item, compact = false }) {
  const router = useRouter();
  const [imgErr, setImgErr] = useState(false);
  const episodeHref = item.episodeId ? `/episode/${item.episodeId}` : null;
  const showHref = `/resource/${item.resourceId}`;
  const shortDate = item.date ? String(item.date).replace(/,\s*\d{4}$/, '') : null;
  const isVideo = item.type === 'video';
  const accentColor = isVideo ? '#e52d27' : GREEN;
  const { play, pause, resume, isPlaying, currentEpisode } = usePlayer();
  const isActive = !isVideo && !!(currentEpisode && currentEpisode.audio_url === item.url);

  async function handlePodcastPlay(e) {
    e.preventDefault();
    if (isActive) { isPlaying ? pause() : resume(); return; }
    let epData = {
      id:               item.episodeId || undefined,
      audio_url:        item.url,
      show_name:        item.show,
      show_resource_id: item.resourceId,
      title:            item.title,
      image:            item.image,
      guid:             item.guid || item.url,
      duration_seconds: item.durationSeconds || null,
    };
    // Already archived (we know its id): no need to register it.
    if (!epData.id) try {
      const res = await fetch('/api/upsert-episode', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guid:             epData.guid,
          show_resource_id: epData.show_resource_id,
          show_name:        epData.show_name,
          title:            epData.title,
          audio_url:        epData.audio_url,
          image:            epData.image,
          duration_seconds: epData.duration_seconds,
        }),
      });
      if (res.ok) { const { id } = await res.json(); epData = { ...epData, id }; }
    } catch {}
    play(epData);
  }

  // YouTube — external link
  if (isVideo) {
    return (
      <a href={item.url} target="_blank" rel="noopener noreferrer"
        style={{ display:'flex', flexDirection:'column', height:'100%', background:'#fff', border:`1px solid ${BORDER}`, borderRadius:8, overflow:'hidden', textDecoration:'none', color:'inherit', transition:'box-shadow 0.15s, transform 0.15s' }}
        onMouseEnter={e => { e.currentTarget.style.boxShadow='0 4px 20px rgba(0,0,0,0.09)'; e.currentTarget.style.transform='translateY(-2px)'; }}
        onMouseLeave={e => { e.currentTarget.style.boxShadow='none'; e.currentTarget.style.transform='translateY(0)'; }}>
        <div style={{ position:'relative', width:'100%', paddingBottom:'56.25%', background:'#f0ede8', overflow:'hidden', flexShrink:0 }}>
          {item.image && !imgErr
            ? <img loading="lazy" src={thumb(item.image, 384)} alt={item.title} onError={() => setImgErr(true)} style={{ position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' }} />
            : <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', background:'#eceae4' }}><span style={{ fontSize:28, color:'#ccc' }}>▶</span></div>
          }
        </div>
        <div style={{ padding:'10px 10px 12px', flex:1 }}>
          <div style={{ fontSize:11, color:accentColor, fontWeight:600, letterSpacing:'0.06em', textTransform:'uppercase', marginBottom:5, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{item.show}</div>
          <div style={{ fontSize:14, fontWeight:600, color:'#111', lineHeight:1.3, marginBottom:6, fontFamily:FONT_DISPLAY,
            display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{item.title}</div>
          {!compact && item.description && <div style={{ fontSize:12, color:'#5f5f5a', lineHeight:1.55, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden', marginBottom:8 }}>{item.description}</div>}
          <div style={{ fontSize:11, color:MUTED, marginTop:'auto' }}>{shortDate}</div>
        </div>
      </a>
    );
  }

  // Podcast — image plays, text navigates to resource page
  return (
    <div style={{ display:'flex', flexDirection:'column', height:'100%', background: isActive ? '#f0faf6' : '#fff', border:`1px solid ${isActive ? GREEN : BORDER}`,
        borderRadius:8, overflow:'hidden', transition:'box-shadow 0.15s, transform 0.15s' }}
      onMouseEnter={e => { e.currentTarget.style.boxShadow='0 4px 20px rgba(0,0,0,0.09)'; e.currentTarget.style.transform='translateY(-2px)'; }}
      onMouseLeave={e => { e.currentTarget.style.boxShadow='none'; e.currentTarget.style.transform='translateY(0)'; }}>
      {/* Artwork — clicking plays */}
      <div onClick={handlePodcastPlay} style={{ position:'relative', width:'100%', paddingBottom:'100%', background:'#f0ede8', overflow:'hidden', cursor:'pointer', flexShrink:0 }}>
        {item.image && !imgErr
          ? <img loading="lazy" src={thumb(item.image, 384)} alt={item.title} onError={() => setImgErr(true)} style={{ position:'absolute', inset:0, width:'100%', height:'100%', objectFit:'cover' }} />
          : <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', background:'#eceae4' }}><span style={{ fontSize:28, color:'#ccc' }}>🎙</span></div>
        }
        <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
          background: isActive ? 'rgba(15,110,86,0.35)' : 'rgba(0,0,0,0.25)',
          opacity: isActive ? 1 : 0, transition:'opacity 0.15s' }}
          onMouseEnter={e => { e.currentTarget.style.opacity='1'; }}
          onMouseLeave={e => { if (!isActive) e.currentTarget.style.opacity='0'; }}>
          <div style={{ width:40, height:40, background:'rgba(255,255,255,0.92)', borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <span style={{ color:GREEN, fontSize:14, marginLeft: isActive && isPlaying ? 0 : 2 }}>
              {isActive && isPlaying ? '⏸' : '▶'}
            </span>
          </div>
        </div>
      </div>
      {/* Text — clicking navigates to resource page */}
      <Link href={episodeHref || showHref} title={episodeHref ? item.title : item.show} style={{ display:'flex', flexDirection:'column', flex:1, padding:'10px 10px 12px', textDecoration:'none', color:'inherit' }}>
        <div
          role={episodeHref ? 'link' : undefined}
          onClick={episodeHref ? (e => { e.preventDefault(); e.stopPropagation(); router.push(showHref); }) : undefined}
          style={{ fontSize:11, color:accentColor, fontWeight:600, letterSpacing:'0.06em', textTransform:'uppercase', marginBottom:5, cursor: episodeHref ? 'pointer' : undefined }}>{item.show}</div>
        <div style={{ fontSize:14, fontWeight:600, color: isActive ? GREEN : '#111', lineHeight:1.3, marginBottom:6, fontFamily:FONT_DISPLAY,
          display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>{item.title}</div>
        {!compact && item.description && <div style={{ fontSize:12, color:'#5f5f5a', lineHeight:1.55, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden', marginBottom:8 }}>{item.description}</div>}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:'auto', gap:8 }}>
          <div style={{ fontSize:11, color:MUTED, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
            {item.duration && <span style={{ color:'#111', fontWeight:600 }}>{item.duration}</span>}
            {item.duration && item.date && <span> · </span>}
            {shortDate}
          </div>
          <div style={{ fontSize:10, color: isActive ? GREEN : MUTED, fontWeight:600, flexShrink:0 }}>
            {isActive && isPlaying ? '▶ Playing' : isActive ? 'Paused' : '▶ Play'}
          </div>
        </div>
      </Link>
    </div>
  );
}

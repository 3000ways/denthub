import { createContext, useContext, useRef, useState, useEffect, useCallback } from 'react';
import { supabase } from './supabase';
import { useAuth } from './auth-context';
import { track } from './analytics';

const PlayerContext = createContext({});

// Journal Briefings (our own podcast) are measured in GA4: briefing_play,
// briefing_next_paper, briefing_complete (see lib/analytics.js). Returns the
// event params for a briefing episode, or null for any other podcast.
function briefingInfo(ep) {
  if (!ep) return null;
  const m = String(ep.guid || '').match(/^tdc:briefing:(\d+)$/);
  if (!m && !/\/briefings\/episodes\//.test(String(ep.audio_url || ep.audioUrl || ''))) return null;
  return { briefing_id: m ? Number(m[1]) : undefined, episode_id: ep.id, show: ep.show_name || undefined, title: ep.title || undefined };
}

// Playback positions for everyone, signed in or not (QA L06): a small map in
// localStorage keyed by episode id (or audio URL), saved every few seconds
// while playing, dropped at the end of an episode, capped at 50 entries.
const POS_KEY = 'tdc_positions';
const posKey = (ep) => (ep?.id ? `id:${ep.id}` : (ep?.audio_url || ep?.audioUrl ? `url:${ep.audio_url || ep.audioUrl}` : null));
function readPositions() { try { return JSON.parse(localStorage.getItem(POS_KEY) || '{}') || {}; } catch { return {}; } }
function savePosition(ep, pos, dur) {
  const k = posKey(ep); if (!k || typeof window === 'undefined') return;
  try {
    const all = readPositions();
    all[k] = { pos: Math.floor(pos), dur: Math.floor(dur || 0), at: Date.now() };
    const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)).slice(0, 50);
    localStorage.setItem(POS_KEY, JSON.stringify(Object.fromEntries(keys.map(x => [x, all[x]]))));
  } catch {}
}
function forgetPosition(ep) { const k = posKey(ep); if (!k) return; try { const all = readPositions(); delete all[k]; localStorage.setItem(POS_KEY, JSON.stringify(all)); } catch {} }
function savedPosition(ep) {
  const k = posKey(ep); if (!k) return 0;
  const e = readPositions()[k]; if (!e) return 0;
  if (e.pos < 10) return 0;
  if (e.dur && e.pos > e.dur * 0.95) return 0;   // finished: start over
  return e.pos;
}

export function PlayerProvider({ children }) {
  const { user } = useAuth();
  const audioRef = useRef(null);
  const [currentEpisode, setCurrentEpisode] = useState(null);
  // Chapters (one per paper) for Journal Briefings episodes: [{ title, start }].
  // Set from the episode object when the page has them, else fetched by episode
  // id. Null for ordinary podcasts.
  const [chapters, setChapters] = useState(null);
  const chaptersRef = useRef(null);
  const positionRef = useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);
  // What the audio element is doing, for the bar's feedback (QA F4):
  //   'idle' | 'loading' (buffering / not yet started) | 'playing' | 'paused' | 'error'
  const [status, setStatus] = useState('idle');
  const [errorMessage, setErrorMessage] = useState(null);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  // Playback speed (persists across episodes + reloads via localStorage)
  const [rate, setRateState] = useState(1);
  // IDs of episodes the user has completed (for "Listened" badges across the UI)
  const [completedIds, setCompletedIds] = useState(new Set());
  const completedFiredRef = useRef(false); // guard so 80% upsert fires only once per episode
  const briefingDoneRef = useRef(false);     // guard so briefing_complete fires once per episode load
  const currentEpisodeRef = useRef(null);    // for callbacks with no deps (next paper)
  const syncTimerRef = useRef(null);

  // Initialize the Audio element once (browser only)
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audioRef.current = audio;

    let lastSave = 0;
    audio.addEventListener('timeupdate', () => {
      setPosition(audio.currentTime);
      const now = Date.now();
      if (now - lastSave > 5000 && currentEpisodeRef.current) { lastSave = now; savePosition(currentEpisodeRef.current, audio.currentTime, audio.duration); }
    });
    audio.addEventListener('durationchange', () => setDuration(isFinite(audio.duration) ? audio.duration : 0));
    audio.addEventListener('play', () => { setIsPlaying(true); setStatus(s => (s === 'error' ? s : 'loading')); });
    audio.addEventListener('playing', () => { setStatus('playing'); setErrorMessage(null); });
    audio.addEventListener('waiting', () => setStatus(s => (s === 'error' ? s : 'loading')));
    audio.addEventListener('pause', () => { setIsPlaying(false); setStatus(s => (s === 'error' ? s : 'paused')); });
    audio.addEventListener('ended', () => { setIsPlaying(false); setStatus('paused'); if (currentEpisodeRef.current) forgetPosition(currentEpisodeRef.current); });
    // A dead or blocked MP3 used to leave the bar stuck at 0:00 with no message.
    audio.addEventListener('error', () => {
      if (!audio.src || audio.src === window.location.href) return; // cleared src, not a real failure
      const code = audio.error && audio.error.code;
      setIsPlaying(false);
      setStatus('error');
      setErrorMessage(code === 2 ? 'A network problem interrupted this episode.' : 'This episode\'s audio could not be loaded.');
    });

    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => audio.play());
      navigator.mediaSession.setActionHandler('pause', () => audio.pause());
      navigator.mediaSession.setActionHandler('seekbackward', ({ seekOffset }) => {
        audio.currentTime = Math.max(0, audio.currentTime - (seekOffset ?? 15));
      });
      navigator.mediaSession.setActionHandler('seekforward', ({ seekOffset }) => {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + (seekOffset ?? 15));
      });
    }

    return () => { audio.pause(); audio.src = ''; };
  }, []);

  // Restore the saved playback speed once (browser only)
  useEffect(() => {
    try {
      const saved = parseFloat(localStorage.getItem('player-rate'));
      // Cap at 2× — older builds allowed 2.5×, don't leave anyone stuck there.
      if (saved && saved > 0) setRateState(Math.min(saved, 2));
    } catch {}
  }, []);

  // Apply the chosen speed to the audio element. Re-runs when the speed OR the
  // episode changes, because the browser resets playbackRate to 1× on a new src.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = rate;
    audio.defaultPlaybackRate = rate;
  }, [rate, currentEpisode]);

  // Load the user's completed episode IDs on sign-in
  useEffect(() => {
    if (!user) { setCompletedIds(new Set()); return; }
    supabase
      .from('listening_progress')
      .select('episode_id')
      .eq('user_id', user.id)
      .eq('completed', true)
      .then(({ data }) => {
        setCompletedIds(new Set((data || []).map(r => r.episode_id)));
      });
  }, [user]);

  // Sync progress to Supabase every 5 seconds while playing
  useEffect(() => {
    if (syncTimerRef.current) clearInterval(syncTimerRef.current);
    if (!isPlaying || !currentEpisode || !user) return;

    syncTimerRef.current = setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;
      const pos = Math.floor(audio.currentTime);
      const dur = Math.floor(audio.duration || currentEpisode.duration_seconds || 0);
      const pct = dur > 0 ? pos / dur : 0;
      const completed = pct >= 0.8;
      upsertProgress(currentEpisode, pos, dur, completed);
    }, 5000);

    return () => clearInterval(syncTimerRef.current);
  }, [isPlaying, currentEpisode, user]);

  // Fire the 80% completion mark as soon as threshold is crossed
  useEffect(() => {
    if (!currentEpisode || !user || completedFiredRef.current) return;
    if (duration > 0 && position / duration >= 0.8) {
      completedFiredRef.current = true;
      const pos = Math.floor(position);
      const dur = Math.floor(duration);
      upsertProgress(currentEpisode, pos, dur, true);
      setCompletedIds(prev => new Set([...prev, currentEpisode.id]));
    }
  }, [position, duration, currentEpisode, user]);

  // GA4: a briefing counts as finished at 90% (the last seconds are the
  // sign-off and music). Fires for every listener, signed in or not.
  useEffect(() => {
    if (briefingDoneRef.current || !(duration > 0) || position / duration < 0.9) return;
    const info = briefingInfo(currentEpisode);
    if (!info) return;
    briefingDoneRef.current = true;
    track('briefing_complete', info);
  }, [position, duration, currentEpisode]);

  async function upsertProgress(episode, posSeconds, durSeconds, completed) {
    if (!user) return;
    const row = {
      user_id:         user.id,
      episode_id:      episode.id,
      show_resource_id: episode.show_resource_id || null,
      position_seconds: posSeconds,
      duration_seconds: durSeconds || episode.duration_seconds || null,
      listened_at:     new Date().toISOString(),
    };
    if (completed) {
      row.completed = true;
      row.completed_at = new Date().toISOString();
    }
    await supabase
      .from('listening_progress')
      .upsert(row, { onConflict: 'user_id,episode_id' });
  }

  const play = useCallback(async (episode) => {
    const audio = audioRef.current;
    if (!audio) return;

    // Resume if same episode is already loaded
    if (currentEpisode?.id === episode.id) {
      audio.play();
      return;
    }

    // Load new episode
    audio.src = episode.audio_url || episode.audioUrl || '';
    setStatus('loading');
    setErrorMessage(null);
    setCurrentEpisode(episode);
    currentEpisodeRef.current = episode;
    setPosition(0);
    setDuration(0);
    completedFiredRef.current = false;
    briefingDoneRef.current = false;
    const bInfo = briefingInfo(episode);
    if (bInfo) track('briefing_play', bInfo);

    // Chapters: from the episode object, or looked up for a briefing episode.
    const own = Array.isArray(episode.chapters) && episode.chapters.length > 1 ? episode.chapters : null;
    chaptersRef.current = own; setChapters(own);
    const isBriefing = String(episode.guid || '').startsWith('tdc:briefing:') || /\/briefings\/episodes\//.test(String(episode.audio_url || ''));
    if (!own && isBriefing && episode.id) {
      fetch(`/api/briefings/chapters?episode_id=${episode.id}`).then(r => (r.ok ? r.json() : null)).then(d => {
        if (d && Array.isArray(d.chapters) && d.chapters.length > 1 && audioRef.current && audioRef.current.src === (episode.audio_url || episode.audioUrl)) { chaptersRef.current = d.chapters; setChapters(d.chapters); }
      }).catch(() => {});
    }

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title:  episode.title   || '',
        artist: episode.show_name || episode.podcast || '',
        album:  episode.show_name || '',
        artwork: episode.image ? [{ src: episode.image, sizes: '512x512' }, { src: episode.image, sizes: '3000x3000' }] : [],
      });
    }

    // Restore saved position if the episode isn't completed yet: the account's
    // record when signed in, otherwise (or when there is none) this browser's.
    let restored = false;
    if (user && episode.id) {
      // maybeSingle: a first-time episode has no row, and .single() logged a 406 on every play.
      const { data } = await supabase
        .from('listening_progress')
        .select('position_seconds, completed')
        .eq('user_id', user.id)
        .eq('episode_id', episode.id)
        .maybeSingle();
      if (data && data.position_seconds > 10 && !data.completed) {
        audio.currentTime = data.position_seconds;
        restored = true;
      }
    }
    if (!restored) {
      const local = savedPosition(episode);
      if (local) audio.currentTime = local;
    }

    audio.play().catch(err => {
      // Autoplay refusals are a browser policy, not a broken file: just sit paused.
      if (err && err.name === 'NotAllowedError') { setStatus('paused'); return; }
      if (err && err.name === 'AbortError') return; // a newer play() superseded this one
      setStatus('error');
      setErrorMessage('This episode\'s audio could not be loaded.');
    });
  }, [currentEpisode, user]);

  // Close the bar: stop the audio, release the file, forget the episode (QA F5).
  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
    setCurrentEpisode(null);
    currentEpisodeRef.current = null;
    chaptersRef.current = null; setChapters(null);
    setIsPlaying(false); setStatus('idle'); setErrorMessage(null);
    setPosition(0); setDuration(0);
    if ('mediaSession' in navigator) { try { navigator.mediaSession.metadata = null; } catch {} }
  }, []);

  // Try the same file again after an error (hosts hiccup; CDNs time out).
  const retry = useCallback(() => {
    const audio = audioRef.current, ep = currentEpisodeRef.current;
    if (!audio || !ep) return;
    setStatus('loading'); setErrorMessage(null);
    audio.src = ep.audio_url || ep.audioUrl || '';
    audio.load();
    audio.play().catch(() => { setStatus('error'); setErrorMessage('Still no luck loading this episode.'); });
  }, []);

  // Which chapter the playhead is in (-1 when there are none).
  const chapterIndex = (() => {
    if (!chapters || !chapters.length) return -1;
    let i = 0;
    for (let k = 0; k < chapters.length; k++) if (position + 0.25 >= Number(chapters[k].start || 0)) i = k;
    return i;
  })();
  const nextChapter = useCallback(() => {
    const ch = chaptersRef.current, audio = audioRef.current;
    if (!ch || !audio) return;
    const now = audio.currentTime;
    const next = ch.find(c => Number(c.start || 0) > now + 0.5);
    const info = briefingInfo(currentEpisodeRef.current);
    if (info) track('briefing_next_paper', { ...info, to_chapter: next ? ch.indexOf(next) + 1 : undefined });
    if (next) audio.currentTime = Number(next.start);
    else audio.currentTime = Math.max(0, (audio.duration || now) - 0.5);
  }, []);
  const prevChapter = useCallback(() => {
    const ch = chaptersRef.current, audio = audioRef.current;
    if (!ch || !audio) return;
    const now = audio.currentTime;
    let cur = 0;
    for (let k = 0; k < ch.length; k++) if (now >= Number(ch[k].start || 0)) cur = k;
    // Early in a chapter: go to the previous one; otherwise restart this one.
    const target = now - Number(ch[cur].start || 0) < 3 && cur > 0 ? ch[cur - 1] : ch[cur];
    audio.currentTime = Number(target.start || 0);
  }, []);
  // Lock-screen / headphone next & previous track → next & previous paper.
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('nexttrack', chapters && chapters.length > 1 ? () => nextChapter() : null);
      navigator.mediaSession.setActionHandler('previoustrack', chapters && chapters.length > 1 ? () => prevChapter() : null);
    } catch {}
  }, [chapters, nextChapter, prevChapter]);

  const pause = useCallback(() => audioRef.current?.pause(), []);

  const resume = useCallback(() => audioRef.current?.play().catch(() => {}), []);

  const seek = useCallback((seconds) => {
    if (audioRef.current) audioRef.current.currentTime = seconds;
  }, []);

  const setRate = useCallback((r) => {
    setRateState(r);
    try { localStorage.setItem('player-rate', String(r)); } catch {}
  }, []);

  const markListened = useCallback(async (episode) => {
    if (!user) return;
    const dur = Math.floor(audioRef.current?.duration || episode.duration_seconds || 0);
    await upsertProgress(episode, dur, dur, true);
    setCompletedIds(prev => new Set([...prev, episode.id]));
  }, [user]);

  const deleteProgress = useCallback(async (episodeId) => {
    if (!user) return;
    await supabase
      .from('listening_progress')
      .delete()
      .eq('user_id', user.id)
      .eq('episode_id', episodeId);
    setCompletedIds(prev => {
      const next = new Set(prev);
      next.delete(episodeId);
      return next;
    });
  }, [user]);

  const percent = duration > 0 ? position / duration : 0;

  return (
    <PlayerContext.Provider value={{
      currentEpisode,
      isPlaying,
      status,
      errorMessage,
      stop,
      retry,
      position,
      duration,
      percent,
      rate,
      completedIds,
      chapters,
      chapterIndex,
      nextChapter,
      prevChapter,
      play,
      pause,
      resume,
      seek,
      setRate,
      markListened,
      deleteProgress,
    }}>
      {children}
    </PlayerContext.Provider>
  );
}

export const usePlayer = () => useContext(PlayerContext);

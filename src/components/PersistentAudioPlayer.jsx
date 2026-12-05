import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Volume2, VolumeX,
  Shuffle, Repeat, ChevronUp, ChevronDown, Music, X,
  ListMusic, GripVertical, Heart, Download
} from 'lucide-react';
import { usePlayer } from '../contexts/PlayerContext.jsx';
import { useGeneration } from '../stores/generationStore.jsx';
import { useTranslation } from '../i18n/useTranslation.js';

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export default function PersistentAudioPlayer() {
  const {
    currentSong, currentIndex, playlist, isPlaying, currentTime, duration, volume,
    shuffle, repeat, playbackRate, setPlaybackRate, analyserRef,
    play, pause, togglePlay, seek, enqueue, playNext, playPrev, clear,
    toggleShuffle, toggleRepeat, setVolume, removeFromQueue,
  } = usePlayer();
  const { history } = useGeneration();
  const { t, lang } = useTranslation();
  const isZh = lang === 'zh';

  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [visualHeights, setVisualHeights] = useState(() =>
    Array.from({ length: 32 }, () => 10 + Math.random() * 90)
  );
  const [mounted, setMounted] = useState(false);
  const [toast, setToast] = useState(null); // {msg, icon, id}
  const toastTimerRef = useRef(null);
  const rafRef = useRef(null);
  const lastSongIdRef = useRef(null);

  // Restore volume from localStorage on mount
  useEffect(() => {
    setMounted(true);
    try {
      const savedVol = localStorage.getItem('zmusic:volume');
      if (savedVol) {
        const v = Math.max(0, Math.min(1, parseFloat(savedVol)));
        if (!isNaN(v) && v !== volume) setVolume(v);
      }
      const savedRate = localStorage.getItem('zmusic:playbackRate');
      if (savedRate) setPlaybackRate(parseFloat(savedRate) || 1);
    } catch {}
  }, []);

  // Persist volume & playbackRate to localStorage
  useEffect(() => {
    if (mounted) {
      try {
        localStorage.setItem('zmusic:volume', String(volume));
        localStorage.setItem('zmusic:playbackRate', String(playbackRate));
      } catch {}
    }
  }, [volume, playbackRate, mounted]);

  // Toast helper
  const showToast = useCallback((msg, icon = '🎵') => {
    const id = Date.now();
    setToast({ msg, icon, id });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1800);
  }, []);

  // Show toast when song changes
  useEffect(() => {
    const songId = currentSong?.id || currentSong?.title;
    if (songId && songId !== lastSongIdRef.current) {
      lastSongIdRef.current = songId;
      showToast(isZh ? `♪ 正在播放 · ${title || '未命名'}` : `♪ Playing · ${title || 'Untitled'}`);
    }
  }, [currentSong, currentIndex]);

  // Keyboard shortcuts: Space, ← →, ↑ ↓, M
  useEffect(() => {
    if (!mounted) return;
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      switch (e.code) {
        case 'Space':
          e.preventDefault(); togglePlay(); break;
        case 'ArrowLeft':
          e.preventDefault(); seek(Math.max(0, currentTime - 5)); showToast(isZh ? '⏪ 后退 5s' : '⏪ -5s'); break;
        case 'ArrowRight':
          e.preventDefault(); seek(Math.min(duration || 0, currentTime + 5)); showToast(isZh ? '⏩ 前进 5s' : '⏩ +5s'); break;
        case 'ArrowUp':
          e.preventDefault(); setVolume(Math.min(1, volume + 0.05)); break;
        case 'ArrowDown':
          e.preventDefault(); setVolume(Math.max(0, volume - 0.05)); break;
        case 'KeyM':
          e.preventDefault(); setVolume(volume > 0 ? 0 : 0.8); showToast(volume > 0 ? '🔇 静音' : '🔊 取消静音'); break;
        case 'KeyN':
          e.preventDefault(); playNext(); break;
        case 'KeyP':
          e.preventDefault(); playPrev(); break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [mounted, togglePlay, seek, currentTime, duration, setVolume, volume, playNext, playPrev, showToast]);

  // Real FFT spectrum — uses Web Audio API AnalyserNode
  useEffect(() => {
    if (!mounted) return;
    // Fallback fake bars (no analyser available)
    if (!analyserRef?.current) {
      if (isPlaying) {
        const interval = setInterval(() => {
          setVisualHeights(Array.from({ length: 32 }, () => 15 + Math.random() * 85));
        }, 120);
        return () => clearInterval(interval);
      }
      return;
    }
    const analyser = analyserRef.current;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const FFT_BARS = 32;
    const step = Math.floor(data.length / FFT_BARS);

    const tick = () => {
      analyser.getByteFrequencyData(data);
      const next = [];
      for (let i = 0; i < FFT_BARS; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) sum += data[i * step + j];
        const avg = sum / step;
        next.push(Math.min(100, (avg / 255) * 100 * (isPlaying ? 1 : 0.25)));
      }
      setVisualHeights(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [mounted, isPlaying, analyserRef]);

  const songsWithAudio = useMemo(() => {
    if (!mounted) return [];
    const audios = [];
    const seen = new Set();
    const push = (h) => {
      const url = h?.audioUrl || h?.audio_url || h?.result?.audioUrl;
      if (url && !seen.has(url)) {
        seen.add(url);
        audios.push(h);
      }
    };
    playlist.forEach(push);
    history.forEach(push);
    return audios;
  }, [history, playlist, mounted]);

  useEffect(() => {
    if (!mounted) return;
    if (playlist.length === 0 && songsWithAudio.length > 0) {
      songsWithAudio.slice(0, 20).forEach(s => enqueue(s));
    }
  }, [songsWithAudio, playlist.length, enqueue, mounted]);

  if (songsWithAudio.length === 0) return null;

  const url = currentSong?.audioUrl || currentSong?.audio_url || currentSong?.result?.audioUrl || '';
  const title = currentSong?.title || currentSong?.creativeProcess?.snapshot?.title ||
    t('player.untitled_song');
  const engineRaw = (currentSong?.engine || currentSong?.creativeProcess?.engine || 'zmusic').toString().toLowerCase();
  const cover = currentSong?.cover_data || currentSong?.coverUrl || currentSong?.imageUrl ||
    currentSong?.creativeProcess?.imageUrl || '';

  // Engine brand color map
  const engineBadge = {
    muse:    { label: 'Muse',   dot: 'bg-cyan-400/80',       text: 'text-cyan-300',       ring: 'ring-cyan-400/30' },
    suno:    { label: 'Suno',   dot: 'bg-amber-400/80',      text: 'text-amber-300',      ring: 'ring-amber-400/30' },
    melo:    { label: 'Melo',   dot: 'bg-emerald-400/80',    text: 'text-emerald-300',    ring: 'ring-emerald-400/30' },
    zmusic:  { label: 'ZMusic', dot: 'bg-fuchsia-400/80',    text: 'text-fuchsia-300',    ring: 'ring-fuchsia-400/30' },
  }[engineRaw] ?? { label: engineRaw, dot: 'bg-gray-400/80', text: 'text-gray-300', ring: 'ring-white/10' };

  // Robust lyrics extractor — tries all known field paths
  const extractLyrics = (song) => {
    if (!song) return '';
    const paths = [
      song?.lyrics,
      song?.result?.lyricsText,
      song?.result?.lyrics,
      song?.creativeProcess?.snapshot?.lyrics,
      song?.creativeProcess?.lyricsText,
      song?.creativeProcess?.lyrics,
      song?.data?.lyrics,
      song?.data?.lyricsText,
    ];
    return paths.find(p => typeof p === 'string' && p.trim()) || '';
  };
  const lyrics = extractLyrics(currentSong);

  const toggleMute = () => setVolume(volume > 0 ? 0 : 0.8);

  const labels = {
    zh: {
      now_playing: '正在播放',
      queue: '播放队列',
      playlist: '播放列表',
      next: '下一首',
      prev: '上一首',
      volume: '音量',
      shuffle: '随机',
      repeat: '循环',
      expand: '展开播放器',
      collapse: '收起',
      no_song_loaded: '未加载歌曲',
      clear_queue: '清空队列',
    },
    en: {
      now_playing: 'Now Playing',
      queue: 'Queue',
      playlist: 'Playlist',
      next: 'Next',
      prev: 'Previous',
      volume: 'Volume',
      shuffle: 'Shuffle',
      repeat: 'Repeat',
      expand: 'Expand Player',
      collapse: 'Collapse',
      no_song_loaded: 'No song loaded',
      clear_queue: 'Clear Queue',
    },
  };
  const L = labels[isZh ? 'zh' : 'en'];

  const progressPct = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <>
      {/* Floating toast — keyboard & song-change notifications */}
      {toast && (
        <div
          key={toast.id}
          className="fixed bottom-20 md:bottom-24 left-1/2 -translate-x-1/2 z-[99999] px-4 py-2 rounded-full bg-black/80 backdrop-blur-xl border border-white/10 shadow-2xl text-xs md:text-sm text-white flex items-center gap-2 animate-fade-in"
        >
          <span className="text-base">{toast.icon}</span>
          <span className="font-medium">{toast.msg}</span>
        </div>
      )}

      <div
        className="fixed bottom-0 left-0 right-0 z-[9998] bg-black/50 backdrop-blur-xl border-t border-white/10 overflow-hidden"
      style={{ boxShadow: '0 -4px 30px rgba(236,72,153,0.15)' }}
    >
      {/* Ambient glow — only active while playing */}
      {isPlaying && (
        <div
          className="absolute inset-0 -z-10 pointer-events-none animate-glow"
          style={{
            background: 'radial-gradient(ellipse at 50% 0%, rgba(236,72,153,0.35), transparent 60%), radial-gradient(ellipse at 20% 100%, rgba(139,92,246,0.25), transparent 50%), radial-gradient(ellipse at 80% 100%, rgba(34,211,238,0.18), transparent 50%)',
          }}
        />
      )}

      <div className="h-0.5 w-full bg-white/5">
        <div
          className="h-full bg-gradient-to-r from-fuchsia-500 via-pink-500 to-violet-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div
        className="relative max-w-7xl mx-auto"
          onClick={(e) => {
            if (e.target.closest('button') || e.target.closest('input')) return;
            if (!expanded) setExpanded(true);
          }}
        >
          <div className="h-14 md:h-16 flex items-center gap-2 md:gap-4 px-2 md:px-4">
            <div className="flex items-center gap-2 md:gap-3 flex-1 min-w-0">
              {/* Vinyl-style cover — rotates while playing */}
              <div className="relative flex-shrink-0">
                {cover ? (
                  <div
                    className={`relative w-10 h-10 md:w-12 md:h-12 rounded-full overflow-hidden border-2 border-white/20 shadow-lg ${isPlaying ? 'animate-spin-slow' : ''}`}
                    style={{ boxShadow: '0 0 0 2px rgba(0,0,0,0.6), 0 4px 14px rgba(0,0,0,0.5)' }}
                  >
                    <img src={cover} alt="" className="w-full h-full object-cover" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-2 h-2 rounded-full bg-black/80 border border-white/30" />
                    </div>
                  </div>
                ) : (
                  <div className={`w-10 h-10 md:w-12 md:h-12 rounded-full bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center border-2 border-white/20 shadow-lg ${isPlaying ? 'animate-spin-slow' : ''}`}>
                    <Music className="w-4 h-4 md:w-5 md:h-5 text-white/90" />
                  </div>
                )}
                {/* Mini visualizer — 6 bars, shows only while playing */}
                {isPlaying && (
                  <div className="absolute -right-1 top-1/2 -translate-y-1/2 flex items-end gap-[2px] h-4">
                    {[0,1,2,3,4,5].map(i => (
                      <div
                        key={i}
                        className="w-[2px] rounded-full bg-gradient-to-t from-fuchsia-400 to-pink-300 animate-bar-dance"
                        style={{ height: '100%', animationDelay: `${i * 90}ms` }}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] md:text-xs font-medium">
                  <span className="text-gray-500">{L.now_playing}</span>
                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white/5 ring-1 ${engineBadge.ring} ${engineBadge.text} font-semibold`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${engineBadge.dot}`} />
                    {engineBadge.label}
                  </span>
                </div>
                <div className="text-sm md:text-[15px] font-bold text-white truncate leading-tight">
                  {title}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 md:gap-2">
              <button
                onClick={(e) => { e.stopPropagation(); playPrev(); }}
                className="p-1.5 md:p-2 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white transition-colors"
                title={L.prev}
              >
                <SkipBack className="w-4 h-4 md:w-5 md:h-5" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); togglePlay(); }}
                className="p-2 md:p-2.5 rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 text-white shadow-lg shadow-fuchsia-500/30 hover:scale-105 transition-transform"
              >
                {isPlaying ? <Pause className="w-4 h-4 md:w-5 md:h-5" /> : <Play className="w-4 h-4 md:w-5 md:h-5 ml-0.5" />}
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); playNext(); }}
                className="p-1.5 md:p-2 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white transition-colors"
                title={L.next}
              >
                <SkipForward className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            </div>

            <div className="hidden md:flex items-center gap-2 w-64">
              <span className="text-[10px] text-gray-500 tabular-nums w-10 text-right">
                {formatTime(currentTime)}
              </span>
              <div className="flex-1 h-1 rounded-full bg-white/5 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-fuchsia-500 via-pink-500 to-violet-500 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="text-[10px] text-gray-500 tabular-nums w-10">
                {formatTime(duration)}
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2 w-36">
              <button
                onClick={(e) => { e.stopPropagation(); toggleMute(); }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
              >
                {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setVolume(Number(e.target.value))}
                className="flex-1 accent-violet-500 h-1"
              />
            </div>

            <div className="flex items-center gap-1">
              {/* Playback speed — cycles 0.5 → 1 → 1.25 → 1.5 → 0.5 */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const rates = [0.5, 1, 1.25, 1.5];
                  const idx = rates.indexOf(playbackRate);
                  setPlaybackRate(rates[(idx + 1) % rates.length]);
                }}
                className={`px-1.5 md:px-2 py-1 rounded-lg text-[10px] md:text-[11px] font-bold tabular-nums transition-colors ${playbackRate !== 1 ? 'text-cyan-300 bg-cyan-500/15' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
                title={isZh ? '播放速度' : 'Playback speed'}
              >
                {playbackRate}x
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); toggleShuffle(); }}
                className={`p-1.5 md:p-2 rounded-lg transition-colors ${shuffle ? 'text-fuchsia-400 bg-fuchsia-500/15' : 'text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
                title={L.shuffle}
              >
                <Shuffle className="w-3.5 h-3.5 md:w-4 md:h-4" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); toggleRepeat(); }}
                className={`p-1.5 md:p-2 rounded-lg transition-colors ${repeat ? 'text-violet-400 bg-violet-500/15' : 'text-gray-400 hover:text-white hover:bg-white/10'
                  }`}
                title={L.repeat}
              >
                <Repeat className="w-3.5 h-3.5 md:w-4 md:h-4" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setShowQueue(s => !s); }}
                className="p-1.5 md:p-2 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                title={L.queue}
              >
                <ListMusic className="w-3.5 h-3.5 md:w-4 md:h-4" />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); setExpanded(v => !v); }}
                className="p-1.5 md:p-2 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
              >
                {expanded
                  ? <ChevronDown className="w-3.5 h-3.5 md:w-4 md:h-4" />
                  : <ChevronUp className="w-3.5 h-3.5 md:w-4 md:h-4" />}
              </button>
            </div>
          </div>

          {expanded && (
            <div
              className="px-3 md:px-6 pb-5 pt-3 border-t border-white/10 animate-fade-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="grid md:grid-cols-[220px,1fr,260px] gap-4 md:gap-6 items-start">
                <div className="flex md:flex-col items-center md:items-start gap-3">
                  {cover ? (
                    <div className={`relative w-20 h-20 md:w-44 md:h-44 rounded-full overflow-hidden border-4 border-black/40 shadow-2xl ${isPlaying ? 'animate-spin-slow' : ''}`}>
                      <img src={cover} alt="" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="w-4 h-4 md:w-6 md:h-6 rounded-full bg-black/90 border border-white/40" />
                      </div>
                      {/* vinyl grooves overlay */}
                      <div className="absolute inset-0 rounded-full pointer-events-none"
                        style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.05), inset 0 0 0 8px rgba(0,0,0,0.3)' }} />
                    </div>
                  ) : (
                    <div className={`w-20 h-20 md:w-44 md:h-44 rounded-full bg-gradient-to-br from-fuchsia-500 via-pink-500 to-violet-600 flex items-center justify-center border-4 border-black/40 shadow-2xl ${isPlaying ? 'animate-spin-slow' : ''}`}>
                      <Music className="w-8 h-8 md:w-16 md:h-16 text-white/80" />
                    </div>
                  )}
                  <div className="md:mt-3 min-w-0">
                    <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/5 ring-1 ${engineBadge.ring} ${engineBadge.text} text-xs font-semibold`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${engineBadge.dot}`} />
                      {engineBadge.label}
                    </div>
                    <div className="text-base md:text-lg font-bold text-white leading-snug line-clamp-2">{title}</div>
                  </div>
                </div>

                <div className="space-y-3">
                  {/* Real FFT visualizer — 32 frequency bands, color-graded */}
                  <div
                    className="flex items-end justify-center h-20 gap-[3px] px-2 py-3 rounded-xl bg-black/30 border border-white/5 overflow-hidden cursor-pointer"
                    title={isZh ? '拖动或点击进度条跳转' : 'Click progress to seek'}
                  >
                    {visualHeights.map((h, i) => {
                      const freqRatio = i / visualHeights.length;
                      // Low freq → fuchsia, Mid → pink, High → cyan/violet
                      const hue = 280 - freqRatio * 120; // 280 fuchsia → 160 cyan
                      return (
                        <div
                          key={i}
                          className="w-1 rounded-t-sm transition-[height] duration-75 ease-out"
                          style={{
                            height: `${isPlaying ? h : h * 0.35}%`,
                            background: `linear-gradient(to top, hsl(${hue}, 85%, 45%), hsl(${hue + 10}, 90%, 65%))`,
                            opacity: isPlaying ? 1 : 0.4,
                            boxShadow: isPlaying ? `0 0 4px hsla(${hue}, 90%, 60%, 0.6)` : 'none',
                          }}
                        />
                      );
                    })}
                  </div>

                  {/* Click-to-seek progress bar */}
                  <div className="space-y-1">
                    <div
                      className="group w-full h-4 flex items-center cursor-pointer"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        const pct = (e.clientX - rect.left) / rect.width;
                        seek(Math.max(0, Math.min(duration || 0, pct * (duration || 0))));
                      }}
                    >
                      <div className="relative w-full h-1.5 rounded-full bg-white/5 overflow-hidden group-hover:h-2 transition-all">
                        <div
                          className="absolute inset-y-0 left-0 bg-gradient-to-r from-fuchsia-500 via-pink-500 to-violet-500 transition-all duration-150"
                          style={{ width: `${progressPct}%` }}
                        />
                        <div
                          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-lg opacity-0 group-hover:opacity-100 transition-opacity"
                          style={{ left: `calc(${progressPct}% - 6px)` }}
                        />
                      </div>
                    </div>
                    <div className="flex justify-between text-[11px] text-gray-500 tabular-nums px-0.5">
                      <span>{formatTime(currentTime)}</span>
                      <span>{formatTime(duration)}</span>
                    </div>
                  </div>

                  <div className="flex justify-center md:hidden items-center gap-2 mt-3">
                    <button
                      onClick={() => playPrev()}
                      className="p-2 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white"
                    >
                      <SkipBack className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => togglePlay()}
                      className="p-3 rounded-full bg-gradient-to-r from-fuchsia-500 to-violet-500 text-white shadow-lg shadow-fuchsia-500/30"
                    >
                      {isPlaying ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
                    </button>
                    <button
                      onClick={() => playNext()}
                      className="p-2 rounded-lg hover:bg-white/10 text-gray-300 hover:text-white"
                    >
                      <SkipForward className="w-5 h-5" />
                    </button>
                  </div>

                  {lyrics ? (
                    <div className="rounded-xl bg-black/40 border border-white/5 overflow-hidden">
                      <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-white/5 bg-gradient-to-r from-fuchsia-500/10 to-violet-500/5">
                        <Music className="w-3 h-3 text-fuchsia-400" />
                        <span className="text-[10px] font-bold text-fuchsia-300 uppercase tracking-wider">
                          {isZh ? '歌词' : 'Lyrics'}
                        </span>
                      </div>
                      <div className="h-28 overflow-y-auto px-3 py-2 text-[11px] md:text-xs text-gray-400 leading-relaxed space-y-0.5 scrollbar-thin"
                        ref={(el) => {
                          if (!el) return;
                          const lines = el.children;
                          const activeIdx = Math.min(
                            Math.floor((progressPct / 100) * lines.length),
                            lines.length - 1
                          );
                          for (let i = 0; i < lines.length; i++) {
                            if (i === activeIdx) {
                              lines[i].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                            }
                          }
                        }}
                      >
                        {(() => {
                          const lines = lyrics.split(/\r?\n/).filter(l => l.trim());
                          const activeIdx = Math.min(
                            Math.floor((progressPct / 100) * lines.length),
                            lines.length - 1
                          );
                          return lines.map((line, i) => (
                            <div
                              key={i}
                              className={`py-0.5 px-1 rounded transition-all duration-200 ${
                                i === activeIdx
                                  ? 'text-fuchsia-200 font-semibold bg-fuchsia-500/10 scale-[1.02]'
                                  : 'text-gray-400 hover:text-gray-200'
                              }`}
                            >
                              {line}
                            </div>
                          ));
                        })()}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-black/20 border border-dashed border-white/10 p-4 text-center text-[11px] text-gray-500">
                      {isZh ? '（这首歌暂时没有歌词）' : '（No lyrics available for this song）'}
                    </div>
                  )}
                </div>

                <div className="hidden md:flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs font-bold text-gray-400 px-1">
                    <span className="flex items-center gap-2">{L.queue}
                      {playlist.length > 1 && (
                        <button
                          onClick={(e) => { e.stopPropagation(); if (confirm(isZh ? '确定清空播放队列？' : 'Clear the play queue?')) clear(); }}
                          className="text-[10px] text-gray-600 hover:text-red-400 font-normal transition-colors"
                          title={L.clear_queue}
                        >
                          🗑 {L.clear_queue}
                        </button>
                      )}
                    </span>
                    <span className="text-gray-600">{playlist.length} {t('player.suffix_songs')}</span>
                  </div>
                  <div className="h-60 overflow-y-auto rounded-xl bg-black/30 border border-white/5 divide-y divide-white/5 scrollbar-thin">
                    {playlist.length === 0 && (
                      <div className="p-4 text-center text-[11px] text-gray-500">{L.no_song_loaded}</div>
                    )}
                    {playlist.map((s, idx) => {
                      const songTitle = s.title || s.creativeProcess?.snapshot?.title || t('player.untitled_short');
                      const e = (s.engine || s.creativeProcess?.engine || '').toString().slice(0, 6);
                      const active = idx === currentIndex;
                      const songUrl = s.audioUrl || s.audio_url || s.result?.audioUrl;
                      const songLyrics = extractLyrics(s);
                      return (
                        <div
                          key={s.id || idx}
                          className={`group flex items-center gap-2 p-2 cursor-pointer transition-all ${active ? 'bg-gradient-to-r from-fuchsia-500/15 to-violet-500/10' : 'hover:bg-white/5'}`}
                          onClick={() => play(s)}
                        >
                          {active && isPlaying ? (
                            <div className="flex items-end gap-0.5 h-4 w-3 flex-shrink-0">
                              <div className="w-0.5 bg-fuchsia-400 rounded-full animate-[equalizer_0.6s_ease-in-out_infinite]" style={{ height: '40%', animationDelay: '0ms' }} />
                              <div className="w-0.5 bg-pink-400 rounded-full animate-[equalizer_0.6s_ease-in-out_infinite]" style={{ height: '100%', animationDelay: '150ms' }} />
                              <div className="w-0.5 bg-violet-400 rounded-full animate-[equalizer_0.6s_ease-in-out_infinite]" style={{ height: '65%', animationDelay: '300ms' }} />
                            </div>
                          ) : (
                            <GripVertical className="w-3 h-3 text-gray-600 flex-shrink-0 group-hover:text-gray-400" />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className={`text-[11px] font-medium truncate ${active ? 'text-fuchsia-300 font-semibold' : 'text-gray-300'}`}>
                              {songTitle}
                            </div>
                            <div className="text-[9px] text-gray-500 truncate flex items-center gap-1">
                              <span>{e}</span>
                              {songLyrics && <span className="text-fuchsia-500/60">♪</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
                            <button
                              className="p-1 rounded hover:bg-white/10 text-gray-500 hover:text-pink-400 transition-colors"
                              title={isZh ? '收藏' : 'Like'}
                              onClick={() => {}}
                            >
                              <Heart className="w-3 h-3" />
                            </button>
                            {songUrl && (
                              <a
                                href={songUrl}
                                download
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 rounded hover:bg-white/10 text-gray-500 hover:text-fuchsia-400 transition-colors"
                                title={isZh ? '下载' : 'Download'}
                                onClick={(e) => { e.stopPropagation(); }}
                              >
                                <Download className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {showQueue && (
        <div
          className="fixed bottom-16 md:bottom-20 right-2 md:right-4 z-[9999] w-72 max-h-[60vh] rounded-2xl bg-black/80 backdrop-blur-2xl border border-white/10 shadow-2xl overflow-hidden animate-slide-in"
        >
          <div className="flex items-center justify-between p-3 border-b border-white/10">
            <div className="flex items-center gap-2">
              <ListMusic className="w-4 h-4 text-fuchsia-400" />
              <span className="text-sm font-bold text-white">{L.playlist}</span>
              <span className="text-[11px] text-gray-500">({playlist.length})</span>
            </div>
            <button
              onClick={() => setShowQueue(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="max-h-[50vh] overflow-y-auto divide-y divide-white/5">
            {playlist.length === 0 && (
              <div className="p-6 text-center text-xs text-gray-500">{L.no_song_loaded}</div>
            )}
            {playlist.map((s, idx) => {
              const songTitle = s.title || s.creativeProcess?.snapshot?.title || t('player.untitled_short');
              const e = (s.engine || s.creativeProcess?.engine || 'ZMusic').toString();
              const active = idx === currentIndex;
              return (
                <div
                  key={s.id || idx}
                  className={`flex items-center gap-2 p-2.5 cursor-pointer ${active ? 'bg-fuchsia-500/10' : 'hover:bg-white/5'}`}
                  onClick={() => play(s)}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-[10px] font-bold tabular-nums ${active ? 'bg-gradient-to-br from-fuchsia-500 to-violet-500 text-white' : 'bg-white/5 text-gray-500'
                    }`}>
                    {idx + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className={`text-xs font-medium truncate ${active ? 'text-fuchsia-300' : 'text-gray-200'}`}>{songTitle}</div>
                    <div className="text-[10px] text-gray-500 truncate">{e}</div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); removeFromQueue(idx); }}
                    className="p-1 rounded hover:bg-red-500/20 text-gray-500 hover:text-red-400 opacity-0 group-hover:opacity-100"
                    style={{ opacity: 1 }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

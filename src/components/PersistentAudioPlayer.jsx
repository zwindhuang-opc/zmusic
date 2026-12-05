import React, { useState, useMemo, useEffect } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Volume2, VolumeX,
  Shuffle, Repeat, ChevronUp, ChevronDown, Music, X,
  ListMusic, GripVertical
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
    shuffle, repeat,
    play, pause, togglePlay, seek, enqueue, playNext, playPrev,
    toggleShuffle, toggleRepeat, setVolume, removeFromQueue,
  } = usePlayer();
  const { history } = useGeneration();
  const { t, lang } = useTranslation();
  const isZh = lang === 'zh';

  const [expanded, setExpanded] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [visualBars] = useState(() =>
    Array.from({ length: 24 }, () => 20 + Math.random() * 80)
  );
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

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
  const engine = (currentSong?.engine || currentSong?.creativeProcess?.engine || 'ZMusic').toString();
  const cover = currentSong?.cover_data || currentSong?.coverUrl || currentSong?.imageUrl ||
    currentSong?.creativeProcess?.imageUrl || '';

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
      <div
        className="fixed bottom-0 left-0 right-0 z-[9998] bg-black/40 backdrop-blur-xl border-t border-white/10"
        style={{ boxShadow: '0 -4px 30px rgba(236,72,153,0.15)' }}
      >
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
              <div className="relative flex-shrink-0">
                {cover ? (
                  <img
                    src={cover}
                    alt=""
                    className="w-10 h-10 md:w-12 md:h-12 rounded-lg object-cover border border-white/10 shadow-lg"
                  />
                ) : (
                  <div className="w-10 h-10 md:w-12 md:h-12 rounded-lg bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center border border-white/10 shadow-lg">
                    <Music className="w-5 h-5 text-white/80" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] md:text-xs text-fuchsia-400 font-semibold uppercase tracking-wide truncate">
                  {L.now_playing} · {engine}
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

            <div className="hidden md:flex items-center gap-3 w-64">
              <span className="text-[10px] text-gray-500 tabular-nums w-10 text-right">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.1}
                value={currentTime}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => seek(Number(e.target.value))}
                className="flex-1 accent-fuchsia-500 h-1"
              />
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
              {/* EQ toggle */}
              <button
                onClick={(e) => { e.stopPropagation(); setEqEnabled(v => !v); showToast(eqEnabled ? '🎛 EQ 关闭' : '🎛 EQ 开启'); }}
                className={`p-1.5 md:p-2 rounded-lg transition-colors ${eqEnabled ? 'text-cyan-300 bg-cyan-500/15' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
                title={isZh ? '均衡器（展开后调节）' : 'Equalizer'}
              >
                <svg className="w-3.5 h-3.5 md:w-4 md:h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>
              </button>
              {/* Keyboard help — ? */}
              <button
                onClick={(e) => { e.stopPropagation(); setShowHelp(h => !h); }}
                className="p-1.5 md:p-2 rounded-lg hover:bg-white/10 text-gray-500 hover:text-white transition-colors font-bold text-xs"
                title={isZh ? '快捷键帮助（按 ? 切换）' : 'Keyboard shortcuts (press ?)'}
              >
                ?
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
                    <img
                      src={cover}
                      alt=""
                      className="w-20 h-20 md:w-44 md:h-44 rounded-xl object-cover border border-white/10 shadow-2xl"
                    />
                  ) : (
                    <div className="w-20 h-20 md:w-44 md:h-44 rounded-xl bg-gradient-to-br from-fuchsia-500 via-pink-500 to-violet-600 flex items-center justify-center border border-white/10 shadow-2xl">
                      <Music className="w-8 h-8 md:w-16 md:h-16 text-white/80" />
                    </div>
                  )}
                  <div className="md:mt-3 min-w-0">
                    <div className="text-xs text-fuchsia-400 font-semibold">{engine}</div>
                    <div className="text-base md:text-lg font-bold text-white leading-snug line-clamp-2">{title}</div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-end justify-center h-16 gap-1 px-2 py-3 rounded-xl bg-black/30 border border-white/5 overflow-hidden">
                    {visualBars.map((h, i) => (
                      <div
                        key={i}
                        className={`w-1.5 rounded-t-sm bg-gradient-to-t from-fuchsia-600 via-pink-500 to-violet-400 ${isPlaying ? 'animate-pulse' : ''}`}
                        style={{
                          height: `${isPlaying ? 30 + Math.random() * 70 : h * 0.4}%`,
                          animationDelay: `${i * 40}ms`,
                          transition: 'height 0.4s ease',
                        }}
                      />
                    ))}
                  </div>

                  <div className="space-y-1">
                    <input
                      type="range"
                      min={0}
                      max={duration || 0}
                      step={0.1}
                      value={currentTime}
                      onChange={(e) => seek(Number(e.target.value))}
                      className="w-full accent-fuchsia-500"
                    />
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

                  {currentSong?.lyrics || currentSong?.result?.lyricsText || currentSong?.creativeProcess?.snapshot?.lyrics ? (
                    <div className="h-24 overflow-y-auto rounded-xl bg-black/40 border border-white/5 p-3 text-[11px] md:text-xs text-gray-400 leading-relaxed space-y-1">
                      {(currentSong.lyrics || currentSong.result?.lyricsText || currentSong.creativeProcess?.snapshot?.lyrics)
                        .split(/\r?\n/)
                        .filter(l => l.trim())
                        .map((line, i) => (
                          <div key={i} className="py-0.5 hover:text-gray-200">{line}</div>
                        ))}
                    </div>
                  ) : null}
                </div>

                {/* Equalizer panel — only when enabled */}
                {eqEnabled && (
                  <div className="rounded-xl bg-black/30 border border-white/5 p-3 animate-fade-in">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider">🎛 {isZh ? '均衡器' : 'Equalizer'}</span>
                        <span className="text-[8px] text-gray-500">±12 dB</span>
                      </div>
                      <button
                        onClick={() => setEqGains({ bass: 0, lowMid: 0, mid: 0, highMid: 0, treble: 0 })}
                        className="text-[9px] text-gray-500 hover:text-white transition-colors"
                        title={isZh ? '重置' : 'Reset'}
                      >
                        {isZh ? '重置' : 'Reset'}
                      </button>
                    </div>
                    <div className="flex items-end justify-between gap-2">
                      {[
                        { key: 'bass',     label: isZh ? '低音' : 'Bass',     freq: '80Hz',     hue: 270 },
                        { key: 'lowMid',   label: isZh ? '低中' : 'LowMid',   freq: '250Hz',    hue: 240 },
                        { key: 'mid',      label: isZh ? '中音' : 'Mid',      freq: '1kHz',     hue: 210 },
                        { key: 'highMid',  label: isZh ? '高中' : 'HighMid',  freq: '4kHz',     hue: 180 },
                        { key: 'treble',   label: isZh ? '高音' : 'Treble',   freq: '12kHz',    hue: 150 },
                      ].map(band => {
                        const val = eqGains[band.key];
                        return (
                          <div key={band.key} className="flex flex-col items-center gap-1 flex-1">
                            <span
                              className="text-[9px] font-bold tabular-nums transition-colors"
                              style={{ color: val === 0 ? '#6b7280' : `hsl(${band.hue}, 85%, 65%)` }}
                            >
                              {val > 0 ? `+${val}` : val}
                            </span>
                            <div className="relative h-20 w-5 rounded-full bg-white/5 border border-white/5 overflow-hidden">
                              {/* Zero line */}
                              <div className="absolute top-1/2 left-0 right-0 h-px bg-white/20" />
                              {/* Filled bar from center */}
                              <div
                                className="absolute left-0 right-0 rounded-full transition-all duration-150"
                                style={{
                                  ...(val >= 0
                                    ? { bottom: '50%', height: `${val / 12 * 50}%`, background: `linear-gradient(to top, hsl(${band.hue}, 85%, 50%), hsl(${band.hue}, 90%, 65%))` }
                                    : { top: '50%', height: `${-val / 12 * 50}%`, background: `linear-gradient(to bottom, hsl(${band.hue}, 70%, 35%), hsl(${band.hue}, 80%, 25%))` }
                                  ),
                                }}
                              />
                            </div>
                            <input
                              type="range"
                              min={-12}
                              max={12}
                              step={0.5}
                              value={val}
                              onChange={(e) => setEqGains(g => ({ ...g, [band.key]: Number(e.target.value) }))}
                              className="w-5 accent-cyan-400 h-1 [writing-mode:vertical-lr] [direction:rtl]"
                              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                            />
                            <span className="text-[9px] text-gray-500 font-medium">{band.label}</span>
                            <span className="text-[7px] text-gray-600">{band.freq}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="hidden md:flex flex-col gap-3">
                  <div className="flex items-center justify-between text-xs font-bold text-gray-400 px-1">
                    <span>{L.queue}</span>
                    <span className="text-gray-600">{playlist.length} {t('player.suffix_songs')}</span>
                  </div>
                  <div className="h-52 overflow-y-auto rounded-xl bg-black/30 border border-white/5 divide-y divide-white/5">
                    {playlist.length === 0 && (
                      <div className="p-4 text-center text-[11px] text-gray-500">{L.no_song_loaded}</div>
                    )}
                    {playlist.map((s, idx) => {
                      const songTitle = s.title || s.creativeProcess?.snapshot?.title || t('player.untitled_short');
                      const e = (s.engine || s.creativeProcess?.engine || '').toString().slice(0, 6);
                      const active = idx === currentIndex;
                      return (
                        <div
                          key={s.id || idx}
                          className={`flex items-center gap-2 p-2 cursor-pointer transition-colors ${active ? 'bg-fuchsia-500/10' : 'hover:bg-white/5'}`}
                          onClick={() => play(s)}
                        >
                          <GripVertical className="w-3 h-3 text-gray-600 flex-shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className={`text-[11px] font-medium truncate ${active ? 'text-fuchsia-300' : 'text-gray-300'}`}>
                              {songTitle}
                            </div>
                            <div className="text-[9px] text-gray-500 truncate">{e}</div>
                          </div>
                          {active && isPlaying && (
                            <div className="flex gap-0.5">
                              <div className="w-0.5 h-3 bg-fuchsia-400 animate-pulse" style={{ animationDelay: '0ms' }} />
                              <div className="w-0.5 h-3 bg-pink-400 animate-pulse" style={{ animationDelay: '120ms' }} />
                              <div className="w-0.5 h-3 bg-violet-400 animate-pulse" style={{ animationDelay: '240ms' }} />
                            </div>
                          )}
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

      {/* Keyboard shortcut help panel */}
      {showHelp && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="w-[min(92vw,420px)] rounded-2xl bg-gradient-to-br from-slate-900 to-black border border-white/10 shadow-2xl p-5 animate-slide-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span className="text-lg">⌨️</span> {isZh ? '快捷键' : 'Keyboard Shortcuts'}
              </h3>
              <button onClick={() => setShowHelp(false)} className="p-1 rounded hover:bg-white/10 text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              {[
                ['Space',    isZh ? '播放 / 暂停'    : 'Play / Pause'],
                ['← →',      isZh ? '后退 / 前进 5s' : 'Seek ±5 seconds'],
                ['↑ ↓',      isZh ? '音量 ±5%'       : 'Volume ±5%'],
                ['M',        isZh ? '静音切换'       : 'Mute toggle'],
                ['N / P',    isZh ? '下一首 / 上一首' : 'Next / Previous'],
                ['?',        isZh ? '显示此面板'     : 'Show this panel'],
                ['Esc',      isZh ? '关闭面板'       : 'Close panels'],
              ].map(([key, label]) => (
                <div key={key} className="flex items-center justify-between py-1.5 px-3 rounded-lg hover:bg-white/5 transition-colors">
                  <kbd className="inline-block px-2 py-0.5 text-[10px] font-mono font-bold text-fuchsia-200 bg-fuchsia-500/10 border border-fuchsia-500/20 rounded">{key}</kbd>
                  <span className="text-gray-300">{label}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-[10px] text-gray-500 text-center">
              {isZh ? '点击播放器任意按钮按 ? 查看帮助 · Esc 关闭' : 'Press ? anytime · Esc to close'}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

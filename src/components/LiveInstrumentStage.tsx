import React from 'react';
import { ArrowUpRight, Disc3, VolumeX } from 'lucide-react';
import { LiveInstrumentSummary, LiveTrackInstrumentState } from '../utils/liveInstruments';

interface MiniMeterBarsProps {
  active: boolean;
  intensity: number; // 0..1
  dark?: boolean;
}

/**
 * 3-bar live acoustic level meter driven by per-track real-time note velocity & decay envelope.
 */
export const MiniMeterBars: React.FC<MiniMeterBarsProps> = ({ active, intensity, dark = false }) => {
  const clamped = active ? Math.max(0.24, Math.min(1, intensity)) : 0;
  const h1 = active ? Math.round(28 + clamped * 68) : 22;
  const h2 = active ? Math.round(42 + clamped * 58) : 22;
  const h3 = active ? Math.round(22 + clamped * 62) : 22;
  const activeColor = dark ? '#76fb91' : '#16a34a';
  const idleColor = dark ? 'rgba(255,255,255,0.22)' : '#d4d4d8';

  return (
    <span className="inline-flex h-3.5 items-end gap-[2px]" aria-hidden="true">
      {[h1, h2, h3].map((pct, i) => (
        <span
          key={i}
          className="w-[2.5px] rounded-full transition-[height,background-color] duration-100"
          style={{
            height: `${pct}%`,
            backgroundColor: active ? activeColor : idleColor,
          }}
        />
      ))}
    </span>
  );
};

interface LiveInstrumentStageProps {
  summary: LiveInstrumentSummary;
  selectedTrackId?: string;
  isPlaying: boolean;
  onSelectTrack?: (trackId: string) => void;
  onOpenInstrumentPicker?: (trackId: string) => void;
  /** Compact variant used inside modal preview */
  compact?: boolean;
  statusTag?: string;
}

/**
 * 此刻演奏乐器实时舞台条：
 * 播放扒谱作品时，直观高亮「此时此刻正在发声的乐器名称、声部及实时弹奏音高/鼓件」，
 * 一眼看清每段音乐由哪些乐器承担，并支持播放中点击热切换音色。
 */
export const LiveInstrumentStage: React.FC<LiveInstrumentStageProps> = ({
  summary,
  selectedTrackId,
  isPlaying,
  onSelectTrack,
  onOpenInstrumentPicker,
  compact = false,
  statusTag,
}) => {
  const hasSounding = isPlaying && summary.soundingTracks.length > 0;

  return (
    <div
      className={`${
        compact
          ? 'rounded-[14px] border border-[#e6e6e6] bg-[#fafafa] px-3 py-2'
          : 'syn-card px-3 py-2'
      } flex shrink-0 flex-wrap items-center gap-2.5 sm:flex-nowrap`}
      aria-label="此刻正在演奏的乐器"
    >
      {/* Left Now-Playing Headline Block */}
      <div className="flex min-w-0 shrink-0 items-center gap-2.5 pl-0.5 sm:max-w-[260px]">
        <span
          className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] transition-all ${
            hasSounding
              ? 'bg-black text-[#76fb91] shadow-[0_4px_14px_rgba(118,251,145,0.4)]'
              : 'bg-[#f2f2f2] text-[#52525b]'
          }`}
        >
          <Disc3 className={`h-3.5 w-3.5 ${hasSounding ? 'animate-spin' : ''}`} style={{ animationDuration: '3.2s' }} />
          {hasSounding && (
            <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#76fb91] ring-2 ring-white" />
          )}
        </span>

        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span
              className={`rounded-full px-1.5 py-[1px] text-[9.5px] font-semibold ${
                hasSounding
                  ? 'bg-[#76fb91] text-black'
                  : isPlaying
                    ? 'bg-[#efefef] text-[#6b6e74]'
                    : 'bg-[#f2f2f2] text-[#73767d]'
              }`}
            >
              {statusTag ?? (hasSounding ? '此刻发声' : isPlaying ? '休止中' : '当前乐器')}
            </span>
            <span className="truncate text-[10px] text-[#8a8d93]">{summary.subline}</span>
          </div>
          <div
            className="font-display mt-0.5 truncate text-[12.5px] font-semibold text-black"
            title={summary.headline}
          >
            {summary.headline}
          </div>
        </div>
      </div>

      <div className="hidden h-7 w-px shrink-0 bg-[#efefef] sm:block" aria-hidden="true" />

      {/* Right Scrollable Per-Track Live Instrument Pills */}
      <div
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
        role="list"
        aria-label="分轨实时发声乐器"
      >
        {summary.tracks.map((tr: LiveTrackInstrumentState) => {
          const isSelected = tr.trackId === selectedTrackId;
          const noteText =
            tr.activeLabels.length > 0
              ? tr.activeLabels.join(' · ') + (tr.activeMidis.length > 3 ? ` +${tr.activeMidis.length - 3}` : '')
              : '';

          return (
            <div
              key={tr.trackId}
              role="listitem"
              onClick={() => onSelectTrack?.(tr.trackId)}
              className={`group flex shrink-0 cursor-pointer items-center gap-2 rounded-[11px] border px-2.5 py-1.5 transition-all duration-150 ${
                tr.isSounding
                  ? 'border-[#76fb91] bg-[#effff2] text-black shadow-[0_3px_12px_rgba(118,251,145,0.34)]'
                  : !tr.isAudible
                    ? 'border-dashed border-[#e5e5e5] bg-[#fafafa] text-[#9ca3af] opacity-65'
                    : isSelected
                      ? 'border-black/25 bg-[#f7f7f7] text-black'
                      : 'border-[#ececec] bg-white text-[#4b4d52] hover:border-black/20 hover:text-black'
              }`}
              title={`${tr.trackName} · ${tr.instrumentName}（${tr.categoryLabel}）${
                noteText ? ` · 正在发声：${noteText}` : ''
              }`}
            >
              <MiniMeterBars active={tr.isSounding} intensity={tr.intensity} />

              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: tr.isSounding ? tr.accentColor : tr.trackColor }}
                aria-hidden="true"
              />

              <div className="flex min-w-0 flex-col leading-none">
                <div className="flex items-center gap-1.5">
                  <span className={`text-[11.5px] font-semibold ${tr.isSounding ? 'text-black' : ''}`}>
                    {tr.instrumentName}
                  </span>
                  {tr.isSounding && noteText && (
                    <span className="font-mono-num rounded-md bg-black px-1.5 py-[2px] text-[9.5px] font-semibold text-[#76fb91]">
                      {noteText}
                    </span>
                  )}
                  {!tr.isAudible && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-[#f0f0f0] px-1 py-[1px] text-[9px] text-[#8a8d93]">
                      <VolumeX className="h-2.5 w-2.5" />
                      {tr.isMuted ? '静音' : '未独奏'}
                    </span>
                  )}
                </div>
                <span className="mt-0.5 max-w-[130px] truncate text-[9.5px] text-[#8a8d93]">
                  {tr.trackName}
                </span>
              </div>

              {onOpenInstrumentPicker && !tr.isAudioClip && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenInstrumentPicker(tr.trackId);
                  }}
                  className={`ml-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition ${
                    tr.isSounding
                      ? 'bg-black/10 text-black hover:bg-black hover:text-[#76fb91]'
                      : 'bg-black/5 text-[#6b6e74] opacity-75 hover:bg-black hover:text-white group-hover:opacity-100'
                  }`}
                  title={`更换「${tr.trackName}」的乐器音色`}
                  aria-label={`更换 ${tr.trackName} 乐器`}
                >
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

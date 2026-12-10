import { useEffect, useRef } from 'react';
import { Music2 } from 'lucide-react';
import { ChordSegment, segmentAtBeat, summarizeProgression } from '../utils/chordAnalysis';

interface ChordStripProps {
  segments: ChordSegment[];
  beatsPerMeasure: number;
  currentBeat: number;
  isPlaying?: boolean;
  onSeek?: (beat: number) => void;
}

/**
 * 和弦进行条：按小节窗口渲染识别出的和弦，随播放高亮当前和弦。
 * 视觉沿用 Synetica：白卡 + 20px 圆角 + 电光薄荷绿唯一高亮。
 */
export function ChordStrip({
  segments,
  beatsPerMeasure,
  currentBeat,
  isPlaying = false,
  onSeek,
}: ChordStripProps) {
  const active = segmentAtBeat(segments, currentBeat);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isPlaying) return;
    const el = activeRef.current;
    if (!el || !scrollerRef.current) return;
    const scroller = scrollerRef.current;
    // 仅在当前和弦跑出可视区时才横向滚动，避免持续抖动
    const left = el.offsetLeft - scroller.scrollLeft;
    const right = left + el.offsetWidth;
    if (left < 8 || right > scroller.clientWidth - 8) {
      scroller.scrollTo({
        left: Math.max(0, el.offsetLeft - scroller.clientWidth / 2 + el.offsetWidth / 2),
        behavior: 'smooth',
      });
    }
  }, [active?.startBeat, isPlaying]);

  const measureOf = (beat: number) => Math.floor(beat / Math.max(1, beatsPerMeasure)) + 1;
  const totalMeasures = segments.length > 0
    ? measureOf(segments[segments.length - 1].startBeat + segments[segments.length - 1].beats - 1e-6)
    : 0;

  return (
    <div className="syn-card flex shrink-0 items-center gap-3 px-3 py-2">
      <div className="flex shrink-0 items-center gap-2 pl-1">
        <span className="syn-brand-pill flex h-6 w-6 items-center justify-center rounded-lg text-black">
          <Music2 className="h-3 w-3" />
        </span>
        <div className="hidden leading-tight sm:block">
          <div className="text-[10px] font-medium text-[#8a8d93]">和弦进行</div>
          <div className="font-mono-num text-[11px] font-semibold text-black">
            {totalMeasures} 小节
          </div>
        </div>
      </div>

      <div className="mr-1 hidden h-6 w-px shrink-0 bg-[#efefef] sm:block" aria-hidden="true" />

      <div
        ref={scrollerRef}
        className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scroll-smooth py-0.5"
        role="list"
        aria-label="和弦进行"
      >
        {segments.length === 0 && (
          <span className="px-1 text-[11px] text-[#8a8d93]">尚无可识别和弦（清空轨道或录几小节旋律试试）</span>
        )}

        {segments.map((seg) => {
          const isActive = active === seg;
          const label = seg.label ?? '—';
          const width = Math.max(38, Math.min(132, 30 + seg.beats * 12));
          const base =
            'group flex shrink-0 items-center justify-center gap-1 rounded-[10px] border px-2 py-1 transition-all';
          const skin = isActive
            ? 'border-[#76fb91] bg-[#76fb91] text-black shadow-[0_4px_14px_rgba(118,251,145,0.45)]'
            : seg.label
              ? 'border-[#ececec] bg-white text-black hover:border-[#0a0a0a]/25 hover:bg-[#fafafa]'
              : 'border-dashed border-[#e3e3e3] bg-[#fafafa] text-[#b6b8bd]';

          return (
            <button
              key={`${seg.startBeat}-${label}`}
              ref={isActive ? activeRef : undefined}
              type="button"
              role="listitem"
              onClick={() => onSeek?.(seg.startBeat)}
              title={`第 ${measureOf(seg.startBeat)} 小节 · ${label}${seg.confidence ? ` · 置信度 ${(seg.confidence * 100).toFixed(0)}%` : ''}`}
              className={`${base} ${skin}`}
              style={{ width }}
            >
              <span
                className={`font-mono-num text-[9px] leading-none ${isActive ? 'text-black/55' : 'text-[#a5a7ac]'}`}
              >
                {measureOf(seg.startBeat)}
              </span>
              <span className="font-display truncate text-[12.5px] font-semibold leading-none">
                {label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="hidden max-w-[240px] shrink-0 items-center gap-2 lg:flex">
        <span className="rounded-full bg-[#f2f2f2] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-[#6b6e74]">
          auto
        </span>
        <span className="truncate text-[11px] font-medium text-[#6b6e74]" title={summarizeProgression(segments)}>
          {summarizeProgression(segments, 8)}
        </span>
      </div>
    </div>
  );
}

import { useMemo } from 'react';
import { Guitar, AlertCircle } from 'lucide-react';
import { ScoreProject } from '../types/music';
import { beatsPerMeasure } from '../utils/musicTheory';
import {
  buildTabNotes,
  layoutTabMeasure,
  TAB_INSTRUMENTS,
  tuningForInstrument,
} from '../utils/tabMapping';

interface TabViewProps {
  project: ScoreProject;
  selectedTrackId: string;
  currentBeat: number;
  isPlaying: boolean;
  onSelectTrack: (trackId: string) => void;
  onSeek: (beat: number) => void;
  onSelectNote?: (noteId: string) => void;
}

const MEASURE_WIDTH = 228;
const STRING_GAP = 15;
const PAD_TOP = 22;

/**
 * 吉他/贝斯/琵琶的六线谱（TAB）视图。
 * 视觉与简谱/五线谱一致：白纸、细线、薄荷绿高亮当前音。
 */
export function TabView({
  project,
  selectedTrackId,
  currentBeat,
  isPlaying,
  onSelectTrack,
  onSeek,
  onSelectNote,
}: TabViewProps) {
  const activeTrack = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  const tuning = tuningForInstrument(activeTrack?.instrument ?? 'acoustic_guitar');
  const measureBeats = beatsPerMeasure(project.timeSignature);
  const stringCount = tuning.strings.length;
  const bodyHeight = PAD_TOP * 2 + (stringCount - 1) * STRING_GAP;

  const tabNotes = useMemo(
    () => (activeTrack ? buildTabNotes(activeTrack.notes, tuning) : []),
    [activeTrack, tuning]
  );

  const totalBeats = useMemo(() => {
    const end = tabNotes.reduce((max, n) => Math.max(max, n.startBeat + n.durationBeats), 0);
    return Math.max(measureBeats, Math.ceil(end / measureBeats) * measureBeats);
  }, [tabNotes, measureBeats]);

  const measureCount = Math.min(64, Math.max(1, Math.round(totalBeats / measureBeats)));
  const isTabInstrument = activeTrack ? TAB_INSTRUMENTS.includes(activeTrack.instrument) : false;

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Header：轨道选择 + 调弦信息 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] px-3 py-2">
        <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
          {project.tracks.map((tr) => {
            const active = tr.id === activeTrack?.id;
            return (
              <button
                key={tr.id}
                type="button"
                onClick={() => onSelectTrack(tr.id)}
                className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'border-[#76fb91] bg-[#76fb91] text-black shadow-[0_2px_8px_rgba(118,251,145,0.4)]'
                    : 'border-[#ececec] bg-white text-[#6b6e74] hover:border-[#d8d8d8] hover:text-black'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: tr.color }}
                  aria-hidden="true"
                />
                {tr.name}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {!isTabInstrument && (
            <span className="flex items-center gap-1 rounded-full bg-[#fff6e5] px-2 py-0.5 text-[10px] font-medium text-[#8a6d1f]">
              <AlertCircle className="h-3 w-3" />
              该乐器无标准定弦，按吉他示意
            </span>
          )}
          <span className="flex items-center gap-1.5 rounded-full bg-[#f2f2f2] px-2.5 py-1 text-[10px] font-medium text-[#4b4d52]">
            <Guitar className="h-3 w-3" />
            {tuning.label}
          </span>
        </div>
      </div>

      {/* 六线谱主体 */}
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div className="flex w-max items-start gap-2">
          {Array.from({ length: measureCount }, (_, barIndex) => {
            const measureStart = barIndex * measureBeats;
            const notes = layoutTabMeasure(tabNotes, measureStart, measureBeats);

            return (
              <div
                key={barIndex}
                className="relative shrink-0 rounded-[12px] border border-[#f0f0f0] bg-white"
                style={{ width: MEASURE_WIDTH, height: bodyHeight }}
              >
                <span className="font-mono-num absolute top-1 left-2 text-[10px] font-medium text-[#b6b8bd]">
                  {barIndex + 1}
                </span>

                {/* 弦线（索引 0 在最下） */}
                {Array.from({ length: stringCount }, (_, s) => {
                  const lineIndex = stringCount - 1 - s;
                  return (
                    <div
                      key={s}
                      className="absolute right-2 left-2 bg-[#cfd1d4]"
                      style={{ height: 1, top: PAD_TOP + lineIndex * STRING_GAP }}
                      aria-hidden="true"
                    />
                  );
                })}

                {/* 拍点刻度 */}
                {Array.from({ length: Math.max(1, Math.round(measureBeats)) }, (_, b) => (
                  <div
                    key={b}
                    className="absolute top-1 bottom-1 w-px bg-[#f5f5f5]"
                    style={{ left: `${(b / measureBeats) * 100}%` }}
                    aria-hidden="true"
                  />
                ))}

                {notes.map((n) => {
                  const active =
                    isPlaying &&
                    currentBeat >= n.startBeat - 0.02 &&
                    currentBeat < n.startBeat + Math.max(0.2, n.durationBeats);
                  const y = PAD_TOP + (stringCount - 1 - Math.max(0, n.string)) * STRING_GAP;

                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        onSeek(n.startBeat);
                        onSelectNote?.(n.id);
                      }}
                      title={`${n.midi} 号音 · ${n.playable ? `第 ${n.string + 1} 弦 ${n.fret} 品` : '超出音域'}`}
                      className={`font-mono-num absolute -translate-x-1/2 -translate-y-1/2 rounded-[5px] px-1 text-[11px] font-semibold leading-none transition ${
                        active
                          ? 'bg-[#76fb91] text-black shadow-[0_2px_8px_rgba(118,251,145,0.55)]'
                          : n.playable
                            ? 'bg-white text-black hover:bg-[#f5f5f5]'
                            : 'bg-white text-[#d0d0d0]'
                      }`}
                      style={{ left: `${n.x * 100}%`, top: y }}
                    >
                      {n.playable ? n.fret : '×'}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

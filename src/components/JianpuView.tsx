import React, { useMemo, useState } from 'react';
import { Moon, Printer, Sun } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DRUM_KIT_PADS, INSTRUMENT_MAP, TANGGU_PADS } from '../data/instruments';
import { NoteEvent, ScoreProject, Track } from '../types/music';
import { getKeyInfo, getScoreTotalBeats, midiToJianpu } from '../utils/musicTheory';

interface JianpuViewProps {
  project: ScoreProject;
  selectedTrackId: string;
  currentBeat: number;
  isPlaying: boolean;
  onSelectTrack: (trackId: string) => void;
  onSeek: (beat: number) => void;
}

interface JianpuToken {
  startBeat: number;
  durationBeats: number;
  notes: NoteEvent[];
  isRest: boolean;
  underlines: 0 | 1 | 2;
  dotted: boolean;
  dashes: number;
}

function decomposeDuration(dur: number): { underlines: 0 | 1 | 2; dotted: boolean; dashes: number } {
  if (dur >= 3.75) return { underlines: 0, dotted: false, dashes: 3 };
  if (dur >= 2.75) return { underlines: 0, dotted: false, dashes: 2 };
  if (dur >= 1.75) return { underlines: 0, dotted: false, dashes: 1 };
  if (dur >= 1.35) return { underlines: 0, dotted: true, dashes: 0 };
  if (dur >= 0.85) return { underlines: 0, dotted: false, dashes: 0 };
  if (dur >= 0.65) return { underlines: 1, dotted: true, dashes: 0 };
  if (dur >= 0.38) return { underlines: 1, dotted: false, dashes: 0 };
  return { underlines: 2, dotted: false, dashes: 0 };
}

function buildMeasureTokens(
  trackNotes: NoteEvent[],
  measureStart: number,
  measureLength: number
): JianpuToken[] {
  const measureEnd = measureStart + measureLength;
  const inMeasure = trackNotes
    .filter((n) => n.startBeat >= measureStart - 0.05 && n.startBeat < measureEnd - 0.04)
    .sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi);

  // Group simultaneous notes (chords) within 0.09 beat window
  const groups: { beat: number; dur: number; notes: NoteEvent[] }[] = [];
  for (const n of inMeasure) {
    const snappedBeat = Math.max(measureStart, Math.round(n.startBeat * 4) / 4);
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.beat - snappedBeat) < 0.09) {
      if (!last.notes.some((x) => x.midi === n.midi)) {
        last.notes.push(n);
      }
      last.dur = Math.max(last.dur, n.durationBeats);
    } else {
      groups.push({ beat: snappedBeat, dur: n.durationBeats, notes: [n] });
    }
  }

  const tokens: JianpuToken[] = [];
  let cursor = measureStart;

  const pushRest = (start: number, length: number) => {
    let rem = Math.round(length * 4) / 4;
    let pos = start;
    while (rem >= 0.24) {
      const chunk = rem >= 2 ? 2 : rem >= 1 ? 1 : rem >= 0.5 ? 0.5 : 0.25;
      const spec = decomposeDuration(chunk);
      tokens.push({
        startBeat: pos,
        durationBeats: chunk,
        notes: [],
        isRest: true,
        underlines: spec.underlines,
        dotted: spec.dotted,
        dashes: spec.dashes,
      });
      pos += chunk;
      rem = Math.round((rem - chunk) * 4) / 4;
    }
  };

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (g.beat > cursor + 0.12) {
      pushRest(cursor, g.beat - cursor);
      cursor = g.beat;
    }
    const nextStart = i + 1 < groups.length ? groups[i + 1].beat : measureEnd;
    const maxAvail = Math.max(0.25, Math.min(measureEnd - g.beat, nextStart - g.beat));
    const displayDur = Math.max(0.25, Math.min(g.dur, maxAvail));
    const spec = decomposeDuration(displayDur);
    tokens.push({
      startBeat: g.beat,
      durationBeats: displayDur,
      notes: g.notes.slice(0, 3), // Keep chord stacks tidy (top 3 notes)
      isRest: false,
      underlines: spec.underlines,
      dotted: spec.dotted,
      dashes: spec.dashes,
    });
    cursor = Math.max(cursor, g.beat + displayDur);
  }

  if (measureEnd - cursor >= 0.24) {
    pushRest(cursor, measureEnd - cursor);
  }

  if (tokens.length === 0) {
    pushRest(measureStart, measureLength);
  }

  return tokens;
}

export const JianpuView: React.FC<JianpuViewProps> = ({
  project,
  selectedTrackId,
  currentBeat,
  isPlaying,
  onSelectTrack,
  onSeek,
}) => {
  const [paperTheme, setPaperTheme] = useState(true);
  const [barsPerRow, setBarsPerRow] = useState<2 | 4>(4);

  const activeTrack: Track | undefined =
    project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  const instDef = activeTrack ? INSTRUMENT_MAP[activeTrack.instrument] : undefined;
  const isPercussion = Boolean(instDef?.isPercussion);
  const keyInfo = getKeyInfo(project.keySignature);
  const numerator = project.timeSignature.numerator || 4;
  const denominator = project.timeSignature.denominator || 4;

  const totalBeats = getScoreTotalBeats(project.tracks, numerator);
  const totalMeasures = Math.max(4, Math.ceil(totalBeats / numerator));

  const measures = useMemo(() => {
    if (!activeTrack) return [];
    const list: { index: number; startBeat: number; tokens: JianpuToken[] }[] = [];
    for (let m = 0; m < totalMeasures; m++) {
      const startBeat = m * numerator;
      list.push({
        index: m,
        startBeat,
        tokens: buildMeasureTokens(activeTrack.notes, startBeat, numerator),
      });
    }
    return list;
  }, [activeTrack, totalMeasures, numerator]);

  const drumLabelMap = useMemo(() => {
    const pads = activeTrack?.instrument === 'tanggu' ? TANGGU_PADS : DRUM_KIT_PADS;
    const map = new Map<number, string>();
    pads.forEach((p) => map.set(p.midi, p.shortName));
    return map;
  }, [activeTrack?.instrument]);

  if (!activeTrack) return null;

  return (
    <div className="flex h-full flex-col bg-[#0d111a]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#111622] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">查看乐谱轨：</span>
          <div className="flex flex-wrap gap-1">
            {project.tracks.map((tr) => (
              <button
                key={tr.id}
                type="button"
                onClick={() => onSelectTrack(tr.id)}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition ${
                  tr.id === activeTrack.id
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tr.color }} />
                <span className="max-w-[120px] truncate">{tr.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={barsPerRow}
            onChange={(e) => setBarsPerRow(Number(e.target.value) as 2 | 4)}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 outline-none"
          >
            <option value={4}>每行 4 小节</option>
            <option value={2}>每行 2 小节（宽松）</option>
          </select>

          <button
            type="button"
            onClick={() => setPaperTheme((v) => !v)}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 hover:border-amber-400/50"
          >
            {paperTheme ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
            <span>{paperTheme ? '暗色模式' : '纸质乐谱'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:text-white"
            title="打印简谱"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>打印</span>
          </button>
        </div>
      </div>

      {/* Sheet Canvas */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div
          className={`mx-auto max-w-5xl rounded-2xl border p-6 sm:p-8 shadow-2xl transition-colors ${
            paperTheme
              ? 'border-amber-200/60 bg-[#fbf8f1] text-stone-900'
              : 'border-slate-800 bg-[#121723] text-slate-100'
          }`}
        >
          {/* Classic Jianpu Sheet Header */}
          <div className="mb-6 text-center">
            <h2 className="font-music-serif text-2xl font-bold tracking-wide">{project.title}</h2>
            <p className={`mt-1 text-xs ${paperTheme ? 'text-stone-500' : 'text-slate-400'}`}>
              {activeTrack.name} · {instDef?.name}
              {project.subtitle ? ` — ${project.subtitle}` : ''}
            </p>
            <div
              className={`mt-4 flex flex-wrap items-center justify-between border-b pb-3 text-sm font-medium ${
                paperTheme ? 'border-stone-300/80 text-stone-700' : 'border-slate-700/80 text-slate-300'
              }`}
            >
              <div className="flex items-center gap-4 font-music-serif">
                <span className="text-base font-bold">{keyInfo.jianpuLabel}</span>
                <span>
                  {numerator}/{denominator}
                </span>
                <span className="font-mono-num">♩ = {project.bpm}</span>
              </div>
              <div className="text-xs opacity-75">点击任意音符可试听并跳转播放位置</div>
            </div>
          </div>

          {/* Measures Grid */}
          <div
            className="grid gap-y-7"
            style={{
              gridTemplateColumns: `repeat(${barsPerRow}, minmax(0, 1fr))`,
            }}
          >
            {measures.map((m) => {
              const isCurrentBar =
                isPlaying && currentBeat >= m.startBeat && currentBeat < m.startBeat + numerator;
              const isLastBar = m.index === measures.length - 1;
              const isRowStart = m.index % barsPerRow === 0;

              return (
                <div
                  key={m.index}
                  onClick={() => onSeek(m.startBeat)}
                  className={`relative flex min-h-[76px] cursor-pointer items-center justify-around px-2.5 py-2 transition ${
                    isRowStart
                      ? paperTheme
                        ? 'border-l-2 border-stone-700'
                        : 'border-l-2 border-slate-500'
                      : ''
                  } ${
                    isLastBar
                      ? paperTheme
                        ? 'border-r-4 border-double border-stone-800'
                        : 'border-r-4 border-double border-slate-400'
                      : paperTheme
                        ? 'border-r border-stone-400/90'
                        : 'border-r border-slate-700'
                  } ${
                    isCurrentBar
                      ? paperTheme
                        ? 'bg-amber-200/45 ring-1 ring-amber-400/70'
                        : 'bg-amber-500/15 ring-1 ring-amber-400/50'
                      : paperTheme
                        ? 'hover:bg-amber-100/40'
                        : 'hover:bg-slate-800/40'
                  }`}
                >
                  {/* Measure Number */}
                  <span
                    className={`absolute top-0.5 left-1.5 font-mono-num text-[10px] ${
                      paperTheme ? 'text-stone-400' : 'text-slate-500'
                    }`}
                  >
                    {m.index + 1}
                  </span>

                  {/* Tokens inside measure */}
                  {m.tokens.map((tok, tIdx) => {
                    const isActive =
                      isPlaying &&
                      currentBeat >= tok.startBeat - 0.02 &&
                      currentBeat < tok.startBeat + Math.max(0.2, tok.durationBeats);

                    return (
                      <div
                        key={tIdx}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSeek(tok.startBeat);
                          if (!tok.isRest) {
                            tok.notes.forEach((n) =>
                              audioEngine.previewNote(
                                activeTrack.instrument,
                                n.midi + (isPercussion ? 0 : activeTrack.transpose),
                                0.45,
                                n.velocity
                              )
                            );
                          }
                        }}
                        className={`flex items-center gap-1 rounded px-1 py-0.5 transition ${
                          isActive
                            ? paperTheme
                              ? 'scale-110 bg-amber-500 text-white shadow-sm'
                              : 'scale-110 bg-amber-400 text-slate-950 shadow-md shadow-amber-500/40'
                            : ''
                        }`}
                      >
                        <div className="flex flex-col items-center leading-none">
                          {tok.isRest ? (
                            <span className="font-music-serif text-xl font-bold opacity-55">0</span>
                          ) : isPercussion ? (
                            <div className="flex flex-col items-center">
                              <span className="text-[9px] opacity-70">
                                {drumLabelMap.get(tok.notes[0].midi) ?? '击'}
                              </span>
                              <span className="font-mono text-lg font-extrabold">×</span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center gap-0.5">
                              {tok.notes.map((n) => {
                                const pitch = midiToJianpu(n.midi + activeTrack.transpose, project.keySignature);
                                const highDots = Math.max(0, Math.min(2, pitch.octaveOffset));
                                const lowDots = Math.max(0, Math.min(2, -pitch.octaveOffset));
                                return (
                                  <div key={n.id} className="relative flex flex-col items-center">
                                    {/* High octave dots */}
                                    <div className="flex h-2.5 flex-col items-center justify-end gap-[1px]">
                                      {Array.from({ length: highDots }).map((_, i) => (
                                        <span
                                          key={i}
                                          className="block h-[3.5px] w-[3.5px] rounded-full bg-current"
                                        />
                                      ))}
                                    </div>
                                    {/* Main degree digit + accidental */}
                                    <div className="relative flex items-start font-music-serif text-xl font-bold leading-none">
                                      {pitch.accidental && (
                                        <span className="mr-[1px] -mt-1 text-[11px] font-sans font-bold">
                                          {pitch.accidental === '#' ? '♯' : '♭'}
                                        </span>
                                      )}
                                      <span>{pitch.degree}</span>
                                    </div>
                                    {/* Low octave dots */}
                                    {lowDots > 0 && (
                                      <div className="mt-[2px] flex flex-col items-center gap-[1px]">
                                        {Array.from({ length: lowDots }).map((_, i) => (
                                          <span
                                            key={i}
                                            className="block h-[3.5px] w-[3.5px] rounded-full bg-current"
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Duration Underlines (1/8 = single, 1/16 = double) */}
                          {tok.underlines > 0 && (
                            <div className="mt-[2px] flex w-full min-w-[14px] flex-col gap-[2px]">
                              <span className="block h-[1.5px] w-full bg-current" />
                              {tok.underlines === 2 && (
                                <span className="block h-[1.5px] w-full bg-current" />
                              )}
                            </div>
                          )}
                        </div>

                        {/* Augmentation dot */}
                        {tok.dotted && <span className="text-base font-bold leading-none">·</span>}

                        {/* Sustain dashes for half / whole notes */}
                        {tok.dashes > 0 && (
                          <div className="flex items-center gap-1.5 pl-1 font-bold opacity-80">
                            {Array.from({ length: tok.dashes }).map((_, di) => (
                              <span key={di}>–</span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

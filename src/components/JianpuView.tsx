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
  onSelectNote?: (noteId: string) => void;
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
  onSelectNote,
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
    <div className="flex h-full flex-col bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] bg-white px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {project.tracks.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => onSelectTrack(tr.id)}
              className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition ${
                tr.id === activeTrack.id
                  ? 'bg-black text-white'
                  : 'bg-[#f4f4f4] text-[#52525b] hover:bg-[#eaeaea] hover:text-black'
              }`}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: tr.id === activeTrack.id ? '#76fb91' : tr.color }}
              />
              <span className="max-w-[120px] truncate">{tr.name}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={barsPerRow}
            onChange={(e) => setBarsPerRow(Number(e.target.value) as 2 | 4)}
            className="syn-select h-7 px-2 text-[11px]"
          >
            <option value={4}>4 小节 / 行</option>
            <option value={2}>2 小节 / 行</option>
          </select>

          <button
            type="button"
            onClick={() => setPaperTheme((v) => !v)}
            className="syn-chip flex h-7 items-center gap-1 px-2.5 text-[11px]"
          >
            {paperTheme ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
            <span>{paperTheme ? '反白谱' : '白底谱'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="syn-chip flex h-7 items-center gap-1 px-2.5 text-[11px]"
            title="打印简谱"
          >
            <Printer className="h-3 w-3" />
            <span>打印</span>
          </button>
        </div>
      </div>

      {/* Editorial Clean Sheet Canvas */}
      <div className="flex-1 overflow-y-auto bg-[#fafafa] p-4 sm:p-6">
        <div
          className={`mx-auto max-w-5xl rounded-[18px] border p-6 sm:p-8 transition-colors ${
            paperTheme
              ? 'border-[#eaeaea] bg-white text-[#0a0a0a] shadow-[var(--shadow-card)]'
              : 'border-[#27272a] bg-[#111113] text-[#f5f5f5]'
          }`}
        >
          {/* Classic Engraved Sheet Header */}
          <div className="mb-6 text-center">
            <h2 className="font-music-serif text-2xl font-bold tracking-wide">{project.title}</h2>
            <div
              className={`mt-4 flex flex-wrap items-center justify-between border-b pb-2.5 text-sm font-medium ${
                paperTheme ? 'border-[#ebebeb] text-[#666]' : 'border-[#2a2a2e] text-[#a1a1aa]'
              }`}
            >
              <div className={`flex items-center gap-4 font-music-serif ${paperTheme ? 'text-black' : 'text-white'}`}>
                <span className="text-base font-bold">{keyInfo.jianpuLabel}</span>
                <span>
                  {numerator}/{denominator}
                </span>
                <span className="font-mono-num text-xs">♩ = {project.bpm}</span>
              </div>
              <div className="text-xs">
                {activeTrack.name} · {instDef?.name}
              </div>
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
                        ? 'border-l-2 border-black'
                        : 'border-l-2 border-white/60'
                      : ''
                  } ${
                    isLastBar
                      ? paperTheme
                        ? 'border-r-4 border-double border-black'
                        : 'border-r-4 border-double border-white/80'
                      : paperTheme
                        ? 'border-r border-[#d4d4d8]'
                        : 'border-r border-white/20'
                  }`}
                  style={{
                    backgroundColor: isCurrentBar ? 'rgba(118, 251, 145, 0.22)' : undefined,
                  }}
                >
                  <span className="absolute top-0.5 left-1.5 font-mono-num text-[9px] opacity-40">
                    {m.index + 1}
                  </span>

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
                          if (!tok.isRest && tok.notes[0]) {
                            onSelectNote?.(tok.notes[0].id);
                          }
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
                        className="flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 transition"
                        style={
                          isActive
                            ? { backgroundColor: '#76fb91', color: '#000000' }
                            : undefined
                        }
                      >
                        <div className="flex flex-col items-center leading-none">
                          {tok.isRest ? (
                            <span className="font-music-serif text-xl font-bold opacity-40">0</span>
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
                                    <div className="flex h-2.5 flex-col items-center justify-end gap-[1px]">
                                      {Array.from({ length: highDots }).map((_, i) => (
                                        <span
                                          key={i}
                                          className="block h-[3.5px] w-[3.5px] rounded-full bg-current"
                                        />
                                      ))}
                                    </div>
                                    <div className="relative flex items-start font-music-serif text-xl font-bold leading-none">
                                      {pitch.accidental && (
                                        <span className="mr-[1px] -mt-1 font-sans text-[11px] font-bold">
                                          {pitch.accidental === '#' ? '♯' : '♭'}
                                        </span>
                                      )}
                                      <span>{pitch.degree}</span>
                                    </div>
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

                          {tok.underlines > 0 && (
                            <div className="mt-[2px] flex w-full min-w-[14px] flex-col gap-[2px]">
                              <span className="block h-[1.5px] w-full bg-current" />
                              {tok.underlines === 2 && (
                                <span className="block h-[1.5px] w-full bg-current" />
                              )}
                            </div>
                          )}
                        </div>

                        {tok.dotted && <span className="text-base font-bold leading-none">·</span>}

                        {tok.dashes > 0 && (
                          <div className="flex items-center gap-1.5 pl-1 font-bold opacity-75">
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

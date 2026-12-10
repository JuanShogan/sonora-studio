import React, { useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { INSTRUMENT_MAP } from '../data/instruments';
import { KeySignature, NoteEvent, ScoreProject, Track } from '../types/music';
import { getKeyInfo, getScoreTotalBeats, midiToStaffPitch } from '../utils/musicTheory';

interface StaffViewProps {
  project: ScoreProject;
  selectedTrackId: string;
  currentBeat: number;
  isPlaying: boolean;
  onSelectTrack: (trackId: string) => void;
  onSeek: (beat: number) => void;
}

type ClefMode = 'auto' | 'treble' | 'bass' | 'grand';

const LINE_SPACING = 10; // Distance between adjacent staff lines
const HALF_STEP_PX = LINE_SPACING / 2; // 5px per diatonic step
// Treble bottom line E4 = diatonicStep 30 (C4=28, D4=29, E4=30, F4=31, G4=32, A4=33, B4=34, C5=35, D5=36, E5=37, F5=38)
const TREBLE_BOTTOM_STEP = 30;
// Bass bottom line G2 = diatonicStep 18 (G2=18, A2=19, B2=20, C3=21, D3=22, E3=23, F3=24, G3=25, A3=26)
const BASS_BOTTOM_STEP = 18;

const SHARP_TREBLE_STEPS = [38, 35, 39, 36, 33, 37, 34]; // F5 C5 G5 D5 A4 E5 B4
const FLAT_TREBLE_STEPS = [34, 37, 33, 36, 32, 35, 31]; // B4 E5 A4 D5 G4 C5 F4
const SHARP_BASS_STEPS = [24, 21, 25, 22, 19, 23, 20]; // F3 C3 G3 D3 A2 E3 B2
const FLAT_BASS_STEPS = [20, 23, 19, 22, 18, 21, 17]; // B2 E3 A2 D3 G2 C3 F2

function stepToY(step: number, bottomLineY: number, bottomStep: number): number {
  return bottomLineY - (step - bottomStep) * HALF_STEP_PX;
}

function renderKeySignature(
  key: KeySignature,
  clef: 'treble' | 'bass',
  startX: number,
  bottomLineY: number,
  color: string
) {
  const { fifths } = getKeyInfo(key);
  if (fifths === 0) return null;
  const isSharp = fifths > 0;
  const count = Math.min(7, Math.abs(fifths));
  const steps =
    clef === 'treble'
      ? isSharp
        ? SHARP_TREBLE_STEPS
        : FLAT_TREBLE_STEPS
      : isSharp
        ? SHARP_BASS_STEPS
        : FLAT_BASS_STEPS;
  const bottomStep = clef === 'treble' ? TREBLE_BOTTOM_STEP : BASS_BOTTOM_STEP;

  return Array.from({ length: count }).map((_, i) => (
    <text
      key={i}
      x={startX + i * 9}
      y={stepToY(steps[i], bottomLineY, bottomStep) + 4}
      fill={color}
      fontSize={15}
      fontFamily="serif"
      fontWeight="bold"
    >
      {isSharp ? '♯' : '♭'}
    </text>
  ));
}

export const StaffView: React.FC<StaffViewProps> = ({
  project,
  selectedTrackId,
  currentBeat,
  isPlaying,
  onSelectTrack,
  onSeek,
}) => {
  const [paperTheme, setPaperTheme] = useState(true);
  const [clefMode, setClefMode] = useState<ClefMode>('auto');

  const activeTrack: Track | undefined =
    project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  const instDef = activeTrack ? INSTRUMENT_MAP[activeTrack.instrument] : undefined;
  const isPercussion = Boolean(instDef?.isPercussion);
  const numerator = project.timeSignature.numerator || 4;
  const denominator = project.timeSignature.denominator || 4;
  const totalBeats = getScoreTotalBeats(project.tracks, numerator);
  const totalMeasures = Math.max(4, Math.ceil(totalBeats / numerator));

  const resolvedClef: 'treble' | 'bass' | 'grand' | 'percussion' = useMemo(() => {
    if (isPercussion) return 'percussion';
    if (clefMode !== 'auto') return clefMode;
    if (!activeTrack) return 'treble';
    if (instDef?.defaultClef === 'bass') return 'bass';
    if (activeTrack.notes.length > 0) {
      const minM = Math.min(...activeTrack.notes.map((n) => n.midi + activeTrack.transpose));
      const maxM = Math.max(...activeTrack.notes.map((n) => n.midi + activeTrack.transpose));
      if (maxM <= 62) return 'bass';
      if (minM < 55 && maxM >= 66) return 'grand';
    }
    return instDef?.defaultClef === 'grand' ? 'grand' : 'treble';
  }, [isPercussion, clefMode, activeTrack, instDef]);

  const barsPerSystem = 4;
  const systemCount = Math.ceil(totalMeasures / barsPerSystem);
  const svgWidth = 960;
  const marginX = 24;
  const headerWidth = 92;
  const measureWidth = (svgWidth - marginX * 2 - headerWidth) / barsPerSystem;
  const isGrand = resolvedClef === 'grand';
  const systemHeight = isGrand ? 196 : 126;

  const inkColor = paperTheme ? '#1c1917' : '#e2e8f0';
  const staffLineColor = paperTheme ? '#78716c' : '#475569';
  const barlineColor = paperTheme ? '#44403c' : '#64748b';
  const activeColor = '#f59e0b';

  if (!activeTrack) return null;

  const renderStaffLines = (yTop: number, xStart: number, xEnd: number) => (
    <g>
      {[0, 1, 2, 3, 4].map((lineIdx) => (
        <line
          key={lineIdx}
          x1={xStart}
          y1={yTop + lineIdx * LINE_SPACING}
          x2={xEnd}
          y2={yTop + lineIdx * LINE_SPACING}
          stroke={staffLineColor}
          strokeWidth={1}
        />
      ))}
    </g>
  );

  const renderNoteOnStaff = (
    note: NoteEvent,
    x: number,
    staffClef: 'treble' | 'bass' | 'percussion',
    yBottomLine: number
  ) => {
    const pitchMidi = note.midi + (isPercussion ? 0 : activeTrack.transpose);
    const isActive =
      isPlaying &&
      currentBeat >= note.startBeat - 0.02 &&
      currentBeat < note.startBeat + Math.max(0.18, note.durationBeats);
    const fill = isActive ? activeColor : inkColor;

    let step = 34;
    let accidental: '' | '#' | 'b' | 'n' = '';
    if (staffClef === 'percussion') {
      // Map drum pieces vertically across the 5-line percussion staff
      if (note.midi <= 36) step = 31; // Kick bottom space
      else if (note.midi <= 40) step = 34; // Snare middle line
      else if (note.midi === 42 || note.midi === 46) step = 39; // Hi-hat above top line
      else if (note.midi >= 49) step = 40; // Crash/Gong high
      else step = 36; // Tom
    } else {
      const sp = midiToStaffPitch(pitchMidi, project.keySignature);
      step = sp.diatonicStep;
      accidental = sp.accidental;
    }

    const bottomStep = staffClef === 'bass' ? BASS_BOTTOM_STEP : TREBLE_BOTTOM_STEP;
    const topStep = bottomStep + 8;
    const cy = stepToY(step, yBottomLine, bottomStep);

    const isWhole = note.durationBeats >= 3.5;
    const isHalf = note.durationBeats >= 1.75 && note.durationBeats < 3.5;
    const isEighth = note.durationBeats <= 0.62 && note.durationBeats > 0.31;
    const isSixteenth = note.durationBeats <= 0.31;
    const isDotted =
      Math.abs(note.durationBeats - 3) < 0.15 ||
      Math.abs(note.durationBeats - 1.5) < 0.15 ||
      Math.abs(note.durationBeats - 0.75) < 0.08;

    const stemUp = step < bottomStep + 4;
    const stemX = stemUp ? x + 5.2 : x - 5.2;
    const stemY2 = stemUp ? cy - 30 : cy + 30;
    const isCymbal = staffClef === 'percussion' && (note.midi === 42 || note.midi === 46 || note.midi >= 49);

    // Ledger lines
    const ledgerLines: number[] = [];
    if (step <= bottomStep - 2) {
      for (let s = bottomStep - 2; s >= step; s -= 2) {
        ledgerLines.push(stepToY(s, yBottomLine, bottomStep));
      }
    } else if (step >= topStep + 2) {
      for (let s = topStep + 2; s <= step; s += 2) {
        ledgerLines.push(stepToY(s, yBottomLine, bottomStep));
      }
    }

    return (
      <g
        key={note.id}
        className="cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          onSeek(note.startBeat);
          audioEngine.previewNote(activeTrack.instrument, pitchMidi, 0.45, note.velocity);
        }}
      >
        {/* Active glow halo */}
        {isActive && <circle cx={x} cy={cy} r={11} fill="rgba(245, 158, 11, 0.25)" />}

        {/* Ledger lines */}
        {ledgerLines.map((ly, li) => (
          <line key={li} x1={x - 10} y1={ly} x2={x + 10} y2={ly} stroke={inkColor} strokeWidth={1.1} />
        ))}

        {/* Accidental */}
        {accidental && (
          <text x={x - 16} y={cy + 4} fill={fill} fontSize={14} fontFamily="serif" fontWeight="bold">
            {accidental === '#' ? '♯' : accidental === 'b' ? '♭' : '♮'}
          </text>
        )}

        {/* Notehead */}
        {isCymbal ? (
          <g stroke={fill} strokeWidth={1.6}>
            <line x1={x - 4.5} y1={cy - 4.5} x2={x + 4.5} y2={cy + 4.5} />
            <line x1={x + 4.5} y1={cy - 4.5} x2={x - 4.5} y2={cy + 4.5} />
          </g>
        ) : (
          <ellipse
            cx={x}
            cy={cy}
            rx={5.8}
            ry={4.1}
            transform={`rotate(-18 ${x} ${cy})`}
            fill={isWhole || isHalf ? (paperTheme ? '#fbf8f1' : '#121723') : fill}
            stroke={fill}
            strokeWidth={isWhole || isHalf ? 1.8 : 1}
          />
        )}

        {/* Stem + Flag */}
        {!isWhole && (
          <>
            <line x1={stemX} y1={cy} x2={stemX} y2={stemY2} stroke={fill} strokeWidth={1.3} />
            {(isEighth || isSixteenth) && (
              <path
                d={
                  stemUp
                    ? `M ${stemX} ${stemY2} C ${stemX + 8} ${stemY2 + 5}, ${stemX + 9} ${stemY2 + 12}, ${stemX + 3} ${stemY2 + 17}`
                    : `M ${stemX} ${stemY2} C ${stemX + 8} ${stemY2 - 5}, ${stemX + 9} ${stemY2 - 12}, ${stemX + 3} ${stemY2 - 17}`
                }
                fill="none"
                stroke={fill}
                strokeWidth={1.6}
              />
            )}
            {isSixteenth && (
              <path
                d={
                  stemUp
                    ? `M ${stemX} ${stemY2 + 6} C ${stemX + 8} ${stemY2 + 11}, ${stemX + 9} ${stemY2 + 18}, ${stemX + 3} ${stemY2 + 23}`
                    : `M ${stemX} ${stemY2 - 6} C ${stemX + 8} ${stemY2 - 11}, ${stemX + 9} ${stemY2 - 18}, ${stemX + 3} ${stemY2 - 23}`
                }
                fill="none"
                stroke={fill}
                strokeWidth={1.6}
              />
            )}
          </>
        )}

        {/* Augmentation Dot */}
        {isDotted && <circle cx={x + 10} cy={cy - 1} r={2} fill={fill} />}
      </g>
    );
  };

  return (
    <div className="flex h-full flex-col bg-[#0d111a]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#111622] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-400">查看五线谱轨：</span>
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
          {!isPercussion && (
            <select
              value={clefMode}
              onChange={(e) => setClefMode(e.target.value as ClefMode)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 outline-none"
            >
              <option value="auto">谱表：智能自动</option>
              <option value="treble">高音谱表 (Treble)</option>
              <option value="bass">低音谱表 (Bass)</option>
              <option value="grand">钢琴大谱表 (Grand)</option>
            </select>
          )}
          <button
            type="button"
            onClick={() => setPaperTheme((v) => !v)}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-200 hover:border-amber-400/50"
          >
            {paperTheme ? <Moon className="h-3.5 w-3.5 text-sky-300" /> : <Sun className="h-3.5 w-3.5 text-amber-300" />}
            <span>{paperTheme ? '暗色模式' : '纸质乐谱'}</span>
          </button>
        </div>
      </div>

      {/* Staff Sheet Content */}
      <div className="flex-1 overflow-auto p-4 sm:p-6">
        <div
          className={`mx-auto max-w-[1000px] rounded-2xl border p-5 sm:p-7 shadow-2xl transition-colors ${
            paperTheme
              ? 'border-amber-200/60 bg-[#fbf8f1] text-stone-900'
              : 'border-slate-800 bg-[#121723] text-slate-100'
          }`}
        >
          {/* Sheet Title */}
          <div className="mb-4 text-center">
            <h2 className="font-music-serif text-2xl font-bold">{project.title}</h2>
            <p className={`mt-1 text-xs ${paperTheme ? 'text-stone-500' : 'text-slate-400'}`}>
              {activeTrack.name} · {instDef?.name} · {getKeyInfo(project.keySignature).label} · ♩={project.bpm}
            </p>
          </div>

          <svg
            viewBox={`0 0 ${svgWidth} ${systemCount * systemHeight + 24}`}
            className="h-auto w-full select-none"
          >
            {Array.from({ length: systemCount }).map((_, sysIdx) => {
              const sysTop = sysIdx * systemHeight + 16;
              const trebleTop = sysTop + 28;
              const trebleBottom = trebleTop + 4 * LINE_SPACING;
              const bassTop = trebleBottom + 36;
              const bassBottom = bassTop + 4 * LINE_SPACING;
              const firstMeasure = sysIdx * barsPerSystem;
              const barsInThisSystem = Math.min(barsPerSystem, totalMeasures - firstMeasure);
              const sysEndX = marginX + headerWidth + barsInThisSystem * measureWidth;

              const sysStartBeat = firstMeasure * numerator;
              const sysEndBeat = (firstMeasure + barsInThisSystem) * numerator;
              const playheadInSys =
                isPlaying && currentBeat >= sysStartBeat && currentBeat < sysEndBeat;
              const playheadX =
                marginX + headerWidth + ((currentBeat - sysStartBeat) / numerator) * measureWidth;

              return (
                <g key={sysIdx}>
                  {/* Staff lines */}
                  {renderStaffLines(trebleTop, marginX, sysEndX)}
                  {isGrand && renderStaffLines(bassTop, marginX, sysEndX)}

                  {/* System Left Connector / Brace */}
                  <line
                    x1={marginX}
                    y1={trebleTop}
                    x2={marginX}
                    y2={isGrand ? bassBottom : trebleBottom}
                    stroke={barlineColor}
                    strokeWidth={isGrand ? 2.5 : 1.5}
                  />

                  {/* Clef Glyph(s) */}
                  {resolvedClef === 'percussion' ? (
                    <g fill={inkColor}>
                      <rect x={marginX + 12} y={trebleTop + 10} width={4} height={20} />
                      <rect x={marginX + 20} y={trebleTop + 10} width={4} height={20} />
                    </g>
                  ) : resolvedClef === 'bass' ? (
                    <text
                      x={marginX + 8}
                      y={trebleTop + 32}
                      fill={inkColor}
                      fontSize={38}
                      fontFamily="serif"
                    >
                      𝄢
                    </text>
                  ) : (
                    <>
                      <text
                        x={marginX + 7}
                        y={trebleTop + 37}
                        fill={inkColor}
                        fontSize={48}
                        fontFamily="serif"
                      >
                        𝄞
                      </text>
                      {isGrand && (
                        <text
                          x={marginX + 8}
                          y={bassTop + 32}
                          fill={inkColor}
                          fontSize={38}
                          fontFamily="serif"
                        >
                          𝄢
                        </text>
                      )}
                    </>
                  )}

                  {/* Key Signature */}
                  {resolvedClef !== 'percussion' &&
                    renderKeySignature(
                      project.keySignature,
                      resolvedClef === 'bass' ? 'bass' : 'treble',
                      marginX + 40,
                      trebleBottom,
                      inkColor
                    )}
                  {isGrand &&
                    renderKeySignature(project.keySignature, 'bass', marginX + 40, bassBottom, inkColor)}

                  {/* Time Signature (first system) */}
                  {sysIdx === 0 && (
                    <g fill={inkColor} fontFamily="serif" fontWeight="bold" fontSize={18} textAnchor="middle">
                      <text x={marginX + headerWidth - 16} y={trebleTop + 17}>
                        {numerator}
                      </text>
                      <text x={marginX + headerWidth - 16} y={trebleTop + 36}>
                        {denominator}
                      </text>
                      {isGrand && (
                        <>
                          <text x={marginX + headerWidth - 16} y={bassTop + 17}>
                            {numerator}
                          </text>
                          <text x={marginX + headerWidth - 16} y={bassTop + 36}>
                            {denominator}
                          </text>
                        </>
                      )}
                    </g>
                  )}

                  {/* Measures in this system */}
                  {Array.from({ length: barsInThisSystem }).map((__, bOffset) => {
                    const barIdx = firstMeasure + bOffset;
                    const barStartBeat = barIdx * numerator;
                    const barEndBeat = barStartBeat + numerator;
                    const barX = marginX + headerWidth + bOffset * measureWidth;
                    const barRightX = barX + measureWidth;
                    const isLastBar = barIdx === totalMeasures - 1;

                    const barNotes = activeTrack.notes.filter(
                      (n) => n.startBeat >= barStartBeat - 0.04 && n.startBeat < barEndBeat - 0.04
                    );

                    return (
                      <g
                        key={barIdx}
                        className="cursor-pointer"
                        onClick={() => onSeek(barStartBeat)}
                      >
                        {/* Invisible clickable hit region */}
                        <rect
                          x={barX}
                          y={trebleTop - 16}
                          width={measureWidth}
                          height={(isGrand ? bassBottom : trebleBottom) - trebleTop + 32}
                          fill="transparent"
                        />

                        {/* Measure Number */}
                        <text
                          x={barX + 4}
                          y={trebleTop - 10}
                          fill={staffLineColor}
                          fontSize={10}
                          fontFamily="monospace"
                        >
                          {barIdx + 1}
                        </text>

                        {/* Barline */}
                        <line
                          x1={barRightX}
                          y1={trebleTop}
                          x2={barRightX}
                          y2={isGrand ? bassBottom : trebleBottom}
                          stroke={barlineColor}
                          strokeWidth={isLastBar ? 3 : 1.2}
                        />
                        {isLastBar && (
                          <line
                            x1={barRightX - 5}
                            y1={trebleTop}
                            x2={barRightX - 5}
                            y2={isGrand ? bassBottom : trebleBottom}
                            stroke={barlineColor}
                            strokeWidth={1.2}
                          />
                        )}

                        {/* Whole-bar rest if empty */}
                        {barNotes.length === 0 ? (
                          <rect
                            x={barX + measureWidth / 2 - 7}
                            y={trebleTop + LINE_SPACING + 1}
                            width={14}
                            height={5}
                            fill={staffLineColor}
                          />
                        ) : (
                          barNotes.map((note) => {
                            const relBeat = Math.max(0, note.startBeat - barStartBeat);
                            const noteX = barX + 18 + (relBeat / numerator) * (measureWidth - 28);
                            const effectiveMidi = note.midi + (isPercussion ? 0 : activeTrack.transpose);
                            if (isGrand) {
                              const useBass = effectiveMidi < 60;
                              return renderNoteOnStaff(
                                note,
                                noteX,
                                useBass ? 'bass' : 'treble',
                                useBass ? bassBottom : trebleBottom
                              );
                            }
                            return renderNoteOnStaff(
                              note,
                              noteX,
                              resolvedClef === 'percussion'
                                ? 'percussion'
                                : resolvedClef === 'bass'
                                  ? 'bass'
                                  : 'treble',
                              trebleBottom
                            );
                          })
                        )}
                      </g>
                    );
                  })}

                  {/* Smooth Real-time SVG Playhead Bar */}
                  {playheadInSys && (
                    <line
                      x1={playheadX}
                      y1={trebleTop - 14}
                      x2={playheadX}
                      y2={(isGrand ? bassBottom : trebleBottom) + 14}
                      stroke={activeColor}
                      strokeWidth={2.2}
                      opacity={0.9}
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};

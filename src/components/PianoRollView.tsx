import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Grid,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DRUM_KIT_PADS, INSTRUMENT_MAP, TANGGU_PADS } from '../data/instruments';
import { NoteEvent, ScoreProject, Track } from '../types/music';
import {
  createId,
  getScoreTotalBeats,
  isBlackKey,
  midiToJianpu,
  midiToNoteName,
} from '../utils/musicTheory';

interface PianoRollViewProps {
  project: ScoreProject;
  selectedTrackId: string;
  currentBeat: number;
  isPlaying: boolean;
  onUpdateTrackNotes: (trackId: string, notes: NoteEvent[]) => void;
  onSeek: (beat: number) => void;
}

const MELODIC_MIN_MIDI = 36; // C2
const MELODIC_MAX_MIDI = 96; // C7
const ROW_HEIGHT_MELODIC = 20;
const ROW_HEIGHT_DRUM = 34;

export const PianoRollView: React.FC<PianoRollViewProps> = ({
  project,
  selectedTrackId,
  currentBeat,
  isPlaying,
  onUpdateTrackNotes,
  onSeek,
}) => {
  const activeTrack: Track | undefined =
    project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0];
  const instDef = activeTrack ? INSTRUMENT_MAP[activeTrack.instrument] : undefined;
  const isPercussion = Boolean(instDef?.isPercussion);

  const [beatWidth, setBeatWidth] = useState(64);
  const [snapGrid, setSnapGrid] = useState<number>(0.25);
  const [drawDuration, setDrawDuration] = useState<number>(0.5);
  const [showGhostNotes, setShowGhostNotes] = useState(true);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredRef = useRef<string>('');

  const rows = useMemo(() => {
    if (isPercussion) {
      const pads = activeTrack?.instrument === 'tanggu' ? TANGGU_PADS : DRUM_KIT_PADS;
      return [...pads].reverse().map((p) => ({
        midi: p.midi,
        label: p.name,
        shortLabel: p.shortName,
        isBlack: false,
        color: p.color,
      }));
    }
    const list: { midi: number; label: string; shortLabel: string; isBlack: boolean; color?: string }[] = [];
    for (let m = MELODIC_MAX_MIDI; m >= MELODIC_MIN_MIDI; m--) {
      list.push({
        midi: m,
        label: midiToNoteName(m),
        shortLabel: midiToNoteName(m),
        isBlack: isBlackKey(m),
      });
    }
    return list;
  }, [isPercussion, activeTrack?.instrument]);

  const rowHeight = isPercussion ? ROW_HEIGHT_DRUM : ROW_HEIGHT_MELODIC;
  const numerator = project.timeSignature.numerator || 4;
  const totalBeats = Math.max(
    numerator * 8,
    getScoreTotalBeats(project.tracks, numerator) + numerator * 2
  );
  const totalWidth = totalBeats * beatWidth;
  const totalHeight = rows.length * rowHeight;

  const midiToRowIndex = useMemo(() => {
    const map = new Map<number, number>();
    rows.forEach((r, idx) => map.set(r.midi, idx));
    return map;
  }, [rows]);

  // Auto-scroll vertically to average pitch when switching tracks/projects
  useEffect(() => {
    const key = `${project.id}:${activeTrack?.id ?? ''}`;
    if (!activeTrack || !scrollContainerRef.current || hasCenteredRef.current === key) return;
    hasCenteredRef.current = key;
    if (isPercussion) {
      scrollContainerRef.current.scrollTop = 0;
      return;
    }
    const avgMidi =
      activeTrack.notes.length > 0
        ? activeTrack.notes.reduce((s, n) => s + n.midi, 0) / activeTrack.notes.length
        : 66;
    const rowIdx = Math.max(0, Math.min(rows.length - 1, MELODIC_MAX_MIDI - Math.round(avgMidi)));
    const targetY = Math.max(0, rowIdx * rowHeight - scrollContainerRef.current.clientHeight * 0.42);
    scrollContainerRef.current.scrollTop = targetY;
  }, [project.id, activeTrack, isPercussion, rows.length, rowHeight]);

  // Auto-follow playhead horizontally during playback
  useEffect(() => {
    if (!isPlaying || !scrollContainerRef.current) return;
    const el = scrollContainerRef.current;
    const playX = currentBeat * beatWidth;
    const visibleStart = el.scrollLeft;
    const visibleEnd = visibleStart + el.clientWidth - 110;
    if (playX > visibleEnd - 60 || playX < visibleStart) {
      el.scrollLeft = Math.max(0, playX - 140);
    }
  }, [currentBeat, isPlaying, beatWidth]);

  // Keyboard Delete for selected note
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedNoteId || !activeTrack) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onUpdateTrackNotes(
          activeTrack.id,
          activeTrack.notes.filter((n) => n.id !== selectedNoteId)
        );
        setSelectedNoteId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedNoteId, activeTrack, onUpdateTrackNotes]);

  // Drag state for moving or resizing a note
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    noteId: string;
    startClientX: number;
    startClientY: number;
    origStartBeat: number;
    origDuration: number;
    origMidi: number;
    lastPreviewMidi: number;
  } | null>(null);

  const [dragPreview, setDragPreview] = useState<{
    noteId: string;
    startBeat: number;
    durationBeats: number;
    midi: number;
  } | null>(null);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !activeTrack) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      const deltaBeats = dx / beatWidth;

      if (drag.mode === 'move') {
        let nextStart = Math.max(0, drag.origStartBeat + deltaBeats);
        if (snapGrid > 0) nextStart = Math.round(nextStart / snapGrid) * snapGrid;

        const origRow = midiToRowIndex.get(drag.origMidi) ?? 0;
        const nextRow = Math.max(0, Math.min(rows.length - 1, origRow + Math.round(dy / rowHeight)));
        const nextMidi = rows[nextRow]?.midi ?? drag.origMidi;

        if (nextMidi !== drag.lastPreviewMidi) {
          drag.lastPreviewMidi = nextMidi;
          audioEngine.previewNote(activeTrack.instrument, nextMidi, 0.25, 0.72);
        }

        setDragPreview({
          noteId: drag.noteId,
          startBeat: nextStart,
          durationBeats: drag.origDuration,
          midi: nextMidi,
        });
      } else {
        let nextDur = Math.max(snapGrid || 0.125, drag.origDuration + deltaBeats);
        if (snapGrid > 0) nextDur = Math.max(snapGrid, Math.round(nextDur / snapGrid) * snapGrid);
        setDragPreview({
          noteId: drag.noteId,
          startBeat: drag.origStartBeat,
          durationBeats: nextDur,
          midi: drag.origMidi,
        });
      }
    };

    const handlePointerUp = () => {
      const drag = dragRef.current;
      if (!drag || !activeTrack) return;
      dragRef.current = null;
      setDragPreview((current) => {
        if (current) {
          onUpdateTrackNotes(
            activeTrack.id,
            activeTrack.notes.map((n) =>
              n.id === current.noteId
                ? {
                    ...n,
                    startBeat: current.startBeat,
                    durationBeats: current.durationBeats,
                    midi: current.midi,
                  }
                : n
            )
          );
        }
        return null;
      });
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [activeTrack, beatWidth, snapGrid, rowHeight, rows, midiToRowIndex, onUpdateTrackNotes]);

  if (!activeTrack) {
    return (
      <div className="flex h-full items-center justify-center text-slate-400">
        请先在左侧添加或选择一个乐器轨
      </div>
    );
  }

  const handleGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rowIdx = Math.max(0, Math.min(rows.length - 1, Math.floor(y / rowHeight)));
    const row = rows[rowIdx];
    if (!row) return;

    let beat = Math.max(0, x / beatWidth);
    if (snapGrid > 0) {
      beat = Math.floor(beat / snapGrid) * snapGrid;
    }

    const newNote: NoteEvent = {
      id: createId('n'),
      midi: row.midi,
      startBeat: beat,
      durationBeats: isPercussion ? Math.min(0.5, drawDuration) : drawDuration,
      velocity: 0.82,
    };

    audioEngine.previewNote(activeTrack.instrument, row.midi, 0.35, 0.82);
    onUpdateTrackNotes(activeTrack.id, [...activeTrack.notes, newNote]);
    setSelectedNoteId(newNote.id);
  };

  const handleNoteDelete = (noteId: string) => {
    onUpdateTrackNotes(
      activeTrack.id,
      activeTrack.notes.filter((n) => n.id !== noteId)
    );
    if (selectedNoteId === noteId) setSelectedNoteId(null);
  };

  const handleShiftOctave = (semitones: number) => {
    if (isPercussion) return;
    onUpdateTrackNotes(
      activeTrack.id,
      activeTrack.notes.map((n) => ({
        ...n,
        midi: Math.max(24, Math.min(104, n.midi + semitones)),
      }))
    );
  };

  const handleQuantizeAll = () => {
    const q = snapGrid > 0 ? snapGrid : 0.25;
    onUpdateTrackNotes(
      activeTrack.id,
      activeTrack.notes.map((n) => ({
        ...n,
        startBeat: Math.max(0, Math.round(n.startBeat / q) * q),
        durationBeats: Math.max(q, Math.round(n.durationBeats / q) * q),
      }))
    );
  };

  const ghostNotes = useMemo(() => {
    if (!showGhostNotes || isPercussion) return [];
    const list: { note: NoteEvent; color: string }[] = [];
    for (const tr of project.tracks) {
      if (tr.id === activeTrack.id || tr.muted) continue;
      if (INSTRUMENT_MAP[tr.instrument]?.isPercussion) continue;
      for (const n of tr.notes) {
        list.push({ note: n, color: tr.color });
      }
    }
    return list;
  }, [showGhostNotes, isPercussion, project.tracks, activeTrack.id]);

  const measureCount = Math.ceil(totalBeats / numerator);
  const subStepPx = Math.max(8, beatWidth * (snapGrid > 0 ? snapGrid : 0.25));

  return (
    <div className="flex h-full flex-col bg-[#0d111a]">
      {/* Piano Roll Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#111622] px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: activeTrack.color }}
            />
            <span className="font-medium text-slate-200">{activeTrack.name}</span>
            <span className="text-slate-500">({activeTrack.notes.length} 音符)</span>
          </div>

          <div className="h-3.5 w-px bg-slate-800" />

          <label className="flex items-center gap-1.5 text-slate-400">
            <Grid className="h-3.5 w-3.5 text-amber-400" />
            <span>吸附</span>
            <select
              value={snapGrid}
              onChange={(e) => setSnapGrid(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-200 outline-none focus:border-amber-400"
            >
              <option value={1}>1/4 拍</option>
              <option value={0.5}>1/8 拍</option>
              <option value={0.25}>1/16 拍</option>
              <option value={0}>自由</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-400">
            <span>笔刷时值</span>
            <select
              value={drawDuration}
              onChange={(e) => setDrawDuration(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-200 outline-none focus:border-amber-400"
            >
              <option value={2}>二分 (2拍)</option>
              <option value={1}>四分 (1拍)</option>
              <option value={0.5}>八分 (0.5拍)</option>
              <option value={0.25}>十六分 (0.25拍)</option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => setShowGhostNotes((v) => !v)}
            className={`flex items-center gap-1 rounded px-2 py-0.5 transition ${
              showGhostNotes
                ? 'bg-slate-800 text-amber-300'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
            title="显示其他乐器轨的参考音符"
          >
            {showGhostNotes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>他轨参考</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {!isPercussion && (
            <>
              <button
                type="button"
                onClick={() => handleShiftOctave(12)}
                className="flex items-center gap-0.5 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 hover:border-slate-700 hover:text-white"
                title="整体升高八度"
              >
                <ArrowUp className="h-3 w-3" />
                <span>+8度</span>
              </button>
              <button
                type="button"
                onClick={() => handleShiftOctave(-12)}
                className="flex items-center gap-0.5 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 hover:border-slate-700 hover:text-white"
                title="整体降低八度"
              >
                <ArrowDown className="h-3 w-3" />
                <span>-8度</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={handleQuantizeAll}
            className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-300 hover:border-amber-500/40 hover:text-amber-300"
            title="按当前吸附网格对齐整轨节奏"
          >
            <Sparkles className="h-3 w-3" />
            <span>量化对齐</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateTrackNotes(activeTrack.id, [])}
            className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-2 py-0.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
            title="清空当前轨音符"
          >
            <Trash2 className="h-3 w-3" />
            <span>清空</span>
          </button>

          <div className="ml-1 flex items-center rounded border border-slate-800 bg-slate-900">
            <button
              type="button"
              onClick={() => setBeatWidth((w) => Math.max(32, w - 12))}
              className="px-1.5 py-0.5 text-slate-400 hover:text-white"
              title="横向缩小"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setBeatWidth((w) => Math.min(130, w + 12))}
              className="px-1.5 py-0.5 text-slate-400 hover:text-white"
              title="横向放大"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Hint bar */}
      <div className="border-b border-slate-800/50 bg-[#0f141e] px-3 py-1 text-[11px] text-slate-500">
        操作提示：左键空白处 <span className="text-slate-300">新建音符</span> · 拖拽音符 <span className="text-slate-300">改音高/位置</span> · 拖右边缘 <span className="text-slate-300">改时值</span> · 右键或按 Delete <span className="text-slate-300">删除</span> · 点击上方小节标尺 <span className="text-slate-300">跳转播放位置</span>
      </div>

      {/* Main Scrollable Roll Area */}
      <div ref={scrollContainerRef} className="relative flex-1 overflow-auto select-none">
        <div
          className="relative flex flex-col"
          style={{ width: totalWidth + 104, minHeight: totalHeight + 28 }}
        >
          {/* Sticky Top Timeline Ruler */}
          <div className="sticky top-0 z-30 flex h-7 border-b border-slate-800 bg-[#121826]">
            <div className="sticky left-0 z-40 flex w-[104px] shrink-0 items-center justify-center border-r border-slate-800 bg-[#121826] text-[10px] font-medium tracking-wider text-slate-400 uppercase">
              {isPercussion ? '打击乐件' : '音高 / 琴键'}
            </div>
            <div
              className="relative cursor-pointer"
              style={{ width: totalWidth }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const beat = Math.max(0, (e.clientX - rect.left) / beatWidth);
                onSeek(snapGrid > 0 ? Math.round(beat / snapGrid) * snapGrid : beat);
              }}
            >
              {Array.from({ length: measureCount }).map((_, m) => (
                <div
                  key={m}
                  className="absolute top-0 bottom-0 border-l border-slate-700/90 pl-1.5 pt-1 text-[10px] font-mono-num text-slate-400"
                  style={{ left: m * numerator * beatWidth, width: numerator * beatWidth }}
                >
                  <span className="font-semibold text-slate-300">{m + 1}</span>
                  <span className="ml-1 text-[9px] text-slate-600">小节</span>
                </div>
              ))}
              {/* Ruler playhead triangle */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-0.5 bg-amber-400"
                style={{ transform: `translateX(${currentBeat * beatWidth}px)` }}
              >
                <div className="absolute -left-[5px] top-0 h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-amber-400" />
              </div>
            </div>
          </div>

          {/* Body: Sticky Left Keys + Note Canvas */}
          <div className="relative flex flex-1">
            {/* Left Keys / Drum Labels */}
            <div
              className="sticky left-0 z-20 w-[104px] shrink-0 border-r border-slate-800 bg-[#101521]"
              style={{ height: totalHeight }}
            >
              {rows.map((row) => {
                const isC = !isPercussion && row.midi % 12 === 0;
                return (
                  <button
                    key={row.midi}
                    type="button"
                    onMouseDown={() => audioEngine.previewNote(activeTrack.instrument, row.midi, 0.4, 0.85)}
                    className={`flex w-full items-center justify-between border-b px-2 text-left text-[10px] transition hover:brightness-125 active:brightness-150 ${
                      isPercussion
                        ? 'border-slate-800 bg-[#151c2c] text-slate-200'
                        : row.isBlack
                          ? 'border-slate-900 bg-[#1a2030] text-slate-400'
                          : isC
                            ? 'border-slate-700/80 bg-[#e6ebf5] font-semibold text-slate-900'
                            : 'border-slate-800/30 bg-[#cfd7e6] text-slate-800'
                    }`}
                    style={{ height: rowHeight }}
                  >
                    {isPercussion ? (
                      <>
                        <span className="flex items-center gap-1.5 truncate">
                          <span
                            className="inline-block h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          <span className="truncate">{row.label}</span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className={row.isBlack ? 'text-[9px] text-slate-500' : 'text-[10px]'}>
                          {isC || row.midi % 12 === 5 || row.midi % 12 === 9 ? row.label : ''}
                        </span>
                        <span className="font-mono-num text-[9px] opacity-60">
                          {!row.isBlack
                            ? (() => {
                                const jp = midiToJianpu(row.midi, project.keySignature);
                                return `${jp.accidental}${jp.degree}`;
                              })()
                            : ''}
                        </span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Interactive Note Grid */}
            <div
              className="relative cursor-crosshair"
              style={{
                width: totalWidth,
                height: totalHeight,
                backgroundImage: `
                  linear-gradient(to right, rgba(148, 163, 184, 0.24) 1px, transparent 1px),
                  linear-gradient(to right, rgba(148, 163, 184, 0.11) 1px, transparent 1px),
                  linear-gradient(to right, rgba(148, 163, 184, 0.045) 1px, transparent 1px)
                `,
                backgroundSize: `${numerator * beatWidth}px 100%, ${beatWidth}px 100%, ${subStepPx}px 100%`,
              }}
              onClick={handleGridClick}
            >
              {/* Horizontal row lane shading */}
              {rows.map((row, idx) => {
                const isOctaveLine = !isPercussion && row.midi % 12 === 0;
                return (
                  <div
                    key={row.midi}
                    className={`pointer-events-none absolute right-0 left-0 border-b ${
                      isOctaveLine
                        ? 'border-slate-700/70'
                        : 'border-slate-800/45'
                    } ${row.isBlack ? 'bg-slate-950/45' : idx % 2 === 0 ? 'bg-transparent' : 'bg-slate-900/15'}`}
                    style={{ top: idx * rowHeight, height: rowHeight }}
                  />
                );
              })}

              {/* Ghost notes from other tracks */}
              {ghostNotes.map(({ note, color }) => {
                const rIdx = midiToRowIndex.get(note.midi);
                if (rIdx === undefined) return null;
                return (
                  <div
                    key={`g_${note.id}`}
                    className="pointer-events-none absolute rounded-[3px] opacity-20"
                    style={{
                      left: note.startBeat * beatWidth + 1,
                      top: rIdx * rowHeight + 3,
                      width: Math.max(6, note.durationBeats * beatWidth - 2),
                      height: rowHeight - 6,
                      backgroundColor: color,
                    }}
                  />
                );
              })}

              {/* Active Track Notes */}
              {activeTrack.notes.map((note) => {
                const live = dragPreview && dragPreview.noteId === note.id ? dragPreview : note;
                const rIdx = midiToRowIndex.get(live.midi);
                if (rIdx === undefined) return null;

                const isSelected = selectedNoteId === note.id;
                const isSounding =
                  isPlaying &&
                  currentBeat >= live.startBeat &&
                  currentBeat < live.startBeat + Math.max(0.15, live.durationBeats);
                const widthPx = Math.max(10, live.durationBeats * beatWidth - 2);
                const jp = !isPercussion ? midiToJianpu(live.midi, project.keySignature) : null;

                return (
                  <div
                    key={note.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedNoteId(note.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      handleNoteDelete(note.id);
                    }}
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      setSelectedNoteId(note.id);
                      const targetRect = e.currentTarget.getBoundingClientRect();
                      const isResizeZone = e.clientX >= targetRect.right - 9 && widthPx >= 18;
                      audioEngine.previewNote(activeTrack.instrument, note.midi, 0.3, note.velocity);
                      dragRef.current = {
                        mode: isResizeZone ? 'resize' : 'move',
                        noteId: note.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origStartBeat: note.startBeat,
                        origDuration: note.durationBeats,
                        origMidi: note.midi,
                        lastPreviewMidi: note.midi,
                      };
                    }}
                    className={`group absolute flex items-center justify-between overflow-hidden rounded-[4px] border px-1 text-[10px] font-medium shadow-sm transition-shadow ${
                      isSounding
                        ? 'z-20 border-white ring-2 ring-amber-300/80 brightness-125'
                        : isSelected
                          ? 'z-10 border-white/90 ring-1 ring-white/50'
                          : 'border-black/35 hover:brightness-110'
                    }`}
                    style={{
                      left: live.startBeat * beatWidth + 1,
                      top: rIdx * rowHeight + 2,
                      width: widthPx,
                      height: rowHeight - 4,
                      backgroundColor: activeTrack.color,
                      opacity: 0.65 + note.velocity * 0.35,
                      cursor: 'grab',
                    }}
                  >
                    <span className="truncate font-semibold text-slate-950/90 drop-shadow-[0_1px_0_rgba(255,255,255,0.3)]">
                      {widthPx > 28
                        ? isPercussion
                          ? rows[rIdx]?.shortLabel
                          : `${midiToNoteName(live.midi)} ${jp ? `(${jp.accidental}${jp.degree})` : ''}`
                        : ''}
                    </span>
                    {/* Right-edge resize handle */}
                    <span
                      className="absolute top-0 right-0 bottom-0 w-2 cursor-ew-resize bg-black/15 opacity-0 transition group-hover:opacity-100"
                      title="拖拽调整音符时值"
                    />
                  </div>
                );
              })}

              {/* Real-time Playhead Cursor */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.9)]"
                style={{ transform: `translateX(${currentBeat * beatWidth}px)` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Circle, Disc, Keyboard, Music2, Sparkles } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { DRUM_KIT_PADS, INSTRUMENT_MAP, TANGGU_PADS } from '../data/instruments';
import { KeySignature, Track } from '../types/music';
import { isBlackKey, midiToJianpu, midiToNoteName } from '../utils/musicTheory';

interface VirtualInstrumentDeckProps {
  track: Track | undefined;
  keySignature: KeySignature;
  activePlaybackMidis: number[];
  isRecording: boolean;
  onToggleRecord: () => void;
  onRecordLiveNote: (midi: number, durationBeats?: number) => void;
}

type SurfaceMode = 'keyboard' | 'strings' | 'drums';

// Computer keyboard mapping (2 octaves: Z..M = lower octave, Q..I = upper octave)
const KEY_TO_SEMITONE: Record<string, number> = {
  z: 0,
  s: 1,
  x: 2,
  d: 3,
  c: 4,
  v: 5,
  g: 6,
  b: 7,
  h: 8,
  n: 9,
  j: 10,
  m: 11,
  q: 12,
  '2': 13,
  w: 14,
  '3': 15,
  e: 16,
  r: 17,
  '5': 18,
  t: 19,
  '6': 20,
  y: 21,
  '7': 22,
  u: 23,
  i: 24,
};

const SEMITONE_TO_KEYCAP: Record<number, string> = Object.entries(KEY_TO_SEMITONE).reduce(
  (acc, [k, semi]) => {
    acc[semi] = k.toUpperCase();
    return acc;
  },
  {} as Record<number, string>
);

const DRUM_KEY_TO_IDX: Record<string, number> = {
  z: 0,
  x: 1,
  c: 2,
  v: 3,
  b: 4,
  n: 5,
  m: 6,
  ',': 7,
};

export const VirtualInstrumentDeck: React.FC<VirtualInstrumentDeckProps> = ({
  track,
  keySignature,
  activePlaybackMidis,
  isRecording,
  onToggleRecord,
  onRecordLiveNote,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [octaveBase, setOctaveBase] = useState(48); // C3..C6 (36 keys)
  const [surfaceOverride, setSurfaceOverride] = useState<'auto' | SurfaceMode>('auto');
  const [pressedMidis, setPressedMidis] = useState<Set<number>>(new Set());
  const [vibratingString, setVibratingString] = useState<number | null>(null);
  const isStrummingRef = useRef(false);
  const lastStrumIdxRef = useRef(-1);

  const instDef = track ? INSTRUMENT_MAP[track.instrument] : undefined;
  const isPercussion = Boolean(instDef?.isPercussion);
  const hasStrings = Boolean(instDef?.defaultStrings && instDef.defaultStrings.length > 0);

  const activeSurface: SurfaceMode = useMemo(() => {
    if (isPercussion) return 'drums';
    if (surfaceOverride !== 'auto') {
      if (surfaceOverride === 'strings' && !hasStrings) return 'keyboard';
      if (surfaceOverride === 'drums') return 'keyboard';
      return surfaceOverride;
    }
    if (track?.instrument === 'guzheng' || track?.instrument === 'harp') return 'strings';
    return 'keyboard';
  }, [isPercussion, surfaceOverride, hasStrings, track?.instrument]);

  const drumPads = useMemo(
    () => (track?.instrument === 'tanggu' ? TANGGU_PADS : DRUM_KIT_PADS),
    [track?.instrument]
  );

  const triggerNoteDown = useCallback(
    (midi: number, sourceKey: string) => {
      if (!track) return;
      audioEngine.noteOn(sourceKey, track.instrument, midi, 0.86);
      setPressedMidis((prev) => {
        const next = new Set(prev);
        next.add(midi);
        return next;
      });
      if (isRecording) {
        onRecordLiveNote(midi, isPercussion ? 0.25 : 0.5);
      }
    },
    [track, isRecording, onRecordLiveNote, isPercussion]
  );

  const triggerNoteUp = useCallback((midi: number, sourceKey: string) => {
    audioEngine.noteOff(sourceKey);
    setPressedMidis((prev) => {
      if (!prev.has(midi)) return prev;
      const next = new Set(prev);
      next.delete(midi);
      return next;
    });
  }, []);

  // Computer QWERTY keyboard playing
  useEffect(() => {
    if (!track || collapsed) return;
    const heldKeys = new Set<string>();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (heldKeys.has(key)) return;

      if (isPercussion) {
        const idx = DRUM_KEY_TO_IDX[key];
        if (idx !== undefined && drumPads[idx]) {
          e.preventDefault();
          heldKeys.add(key);
          triggerNoteDown(drumPads[idx].midi, `kbd_${key}`);
        }
        return;
      }

      const semi = KEY_TO_SEMITONE[key];
      if (semi !== undefined) {
        e.preventDefault();
        heldKeys.add(key);
        const midi = Math.max(24, Math.min(104, octaveBase + 12 + semi));
        triggerNoteDown(midi, `kbd_${key}`);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!heldKeys.has(key)) return;
      heldKeys.delete(key);
      if (isPercussion) {
        const idx = DRUM_KEY_TO_IDX[key];
        if (idx !== undefined && drumPads[idx]) {
          triggerNoteUp(drumPads[idx].midi, `kbd_${key}`);
        }
      } else {
        const semi = KEY_TO_SEMITONE[key];
        if (semi !== undefined) {
          const midi = Math.max(24, Math.min(104, octaveBase + 12 + semi));
          triggerNoteUp(midi, `kbd_${key}`);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      audioEngine.releaseAllLiveNotes();
    };
  }, [track, collapsed, isPercussion, drumPads, octaveBase, triggerNoteDown, triggerNoteUp]);

  // Build 3-octave keyboard keys (36 semitones starting from octaveBase)
  const pianoKeys = useMemo(() => {
    const whites: { midi: number; index: number; keyCap?: string }[] = [];
    const blacks: { midi: number; whiteLeftIndex: number; keyCap?: string }[] = [];
    let wCount = 0;
    for (let i = 0; i <= 36; i++) {
      const midi = octaveBase + i;
      const relToKbdBase = midi - (octaveBase + 12);
      const keyCap = SEMITONE_TO_KEYCAP[relToKbdBase];
      if (isBlackKey(midi)) {
        blacks.push({ midi, whiteLeftIndex: wCount - 1, keyCap });
      } else {
        whites.push({ midi, index: wCount, keyCap });
        wCount++;
      }
    }
    return { whites, blacks, whiteCount: wCount };
  }, [octaveBase]);

  const activeSet = useMemo(() => {
    const s = new Set<number>(pressedMidis);
    activePlaybackMidis.forEach((m) => s.add(m));
    return s;
  }, [pressedMidis, activePlaybackMidis]);

  if (!track || !instDef) return null;

  return (
    <div className="shrink-0 border-t border-[color:var(--line-strong)] bg-[var(--surface)]">
      {/* Deck Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--line)] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex items-center gap-1.5 font-mono-num text-[11px] font-semibold tracking-wider text-[color:var(--ink)] uppercase hover:text-[color:var(--accent)]"
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>演奏台</span>
          </button>

          <span className="flex items-center gap-1.5 rounded-[3px] border border-[color:var(--line)] bg-[var(--bg)] px-2 py-0.5 text-[11px] text-[color:var(--muted)]">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: track.color }} />
            <span className="text-[color:var(--ink)]">{instDef.name}</span>
          </span>

          {!isPercussion && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setSurfaceOverride('keyboard')}
                className={`hw-btn h-6 px-2 text-[11px] ${
                  activeSurface === 'keyboard' ? '!border-[color:var(--accent)] !text-[color:var(--accent)]' : 'text-[color:var(--muted)]'
                }`}
              >
                <Keyboard className="h-3 w-3" />
                <span>琴键</span>
              </button>
              {hasStrings && (
                <button
                  type="button"
                  onClick={() => setSurfaceOverride('strings')}
                  className={`hw-btn h-6 px-2 text-[11px] ${
                    activeSurface === 'strings' ? '!border-[color:var(--accent)] !text-[color:var(--accent)]' : 'text-[color:var(--muted)]'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{track.instrument === 'guzheng' ? '古筝刮奏弦' : '拨弦'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isPercussion && activeSurface === 'keyboard' && (
            <div className="flex items-center gap-1 rounded-[3px] border border-[color:var(--line-strong)] bg-[var(--bg)] px-1.5 py-0.5 font-mono-num text-[11px] text-[color:var(--muted)]">
              <span>OCT</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.max(24, b - 12))}
                className="px-1 text-[color:var(--ink)] hover:text-[color:var(--accent)]"
              >
                −
              </button>
              <span className="text-[color:var(--ink)]">{midiToNoteName(octaveBase)}</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.min(72, b + 12))}
                className="px-1 text-[color:var(--ink)] hover:text-[color:var(--accent)]"
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleRecord}
            className={`hw-btn h-6 px-2.5 text-[11px] ${
              isRecording ? '!border-[color:var(--danger)] !bg-[var(--danger)] !text-white' : ''
            }`}
            title="开启后弹奏的每个音符将实时录入当前乐器轨"
          >
            <Circle className={`h-2 w-2 ${isRecording ? 'fill-white text-white' : 'fill-[var(--danger)] text-[color:var(--danger)]'}`} />
            <span>{isRecording ? 'REC 中' : '弹奏录谱'}</span>
          </button>

          <span className="hidden font-mono-num text-[10px] text-[color:var(--dim)] xl:inline">
            KBD: {isPercussion ? 'Z–M / ,' : 'Z–M · Q–I'}
          </span>
        </div>
      </div>

      {/* Recessed Hardware Playing Surface */}
      {!collapsed && (
        <div
          className="h-[136px] select-none bg-[var(--well)] px-3 py-2"
          style={{ boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.35)' }}
        >
          {activeSurface === 'drums' ? (
            <div className="grid h-full grid-cols-4 gap-2 sm:grid-cols-8">
              {drumPads.map((pad) => {
                const isHit = activeSet.has(pad.midi);
                return (
                  <button
                    key={pad.midi}
                    type="button"
                    onPointerDown={() => triggerNoteDown(pad.midi, `pad_${pad.midi}`)}
                    onPointerUp={() => triggerNoteUp(pad.midi, `pad_${pad.midi}`)}
                    onPointerLeave={() => triggerNoteUp(pad.midi, `pad_${pad.midi}`)}
                    className="relative flex flex-col items-center justify-center rounded-[4px] border text-center transition-transform active:scale-[0.98]"
                    style={{
                      backgroundColor: isHit ? 'var(--accent)' : 'var(--surface-2)',
                      borderColor: isHit ? 'var(--accent)' : 'var(--line-strong)',
                      color: isHit ? 'var(--accent-ink)' : 'var(--ink)',
                    }}
                  >
                    <span
                      className="absolute top-2 left-2 h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: isHit ? 'var(--accent-ink)' : pad.color }}
                    />
                    <Disc className="mb-1 h-4 w-4 opacity-70" />
                    <span className="text-xs font-semibold">{pad.shortName}</span>
                    <span className="mt-0.5 text-[10px] opacity-65">{pad.name.split(' ')[0]}</span>
                    <span className="absolute top-1.5 right-2 font-mono-num text-[9px] opacity-55">
                      {pad.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : activeSurface === 'strings' && instDef.defaultStrings ? (
            <div
              className="relative flex h-full flex-col overflow-hidden rounded-[4px] border border-[#4a3728] bg-[#1e1712] px-4 py-1"
              style={{ boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.6)' }}
              onPointerUp={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
              onPointerLeave={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
            >
              <div className="pointer-events-none mb-0.5 flex shrink-0 items-center justify-between text-[10px] text-[#c9b7a2]">
                <span className="font-mono-num tracking-wider uppercase opacity-70">STRINGS // GLISSANDO</span>
                <span className="flex items-center gap-1 opacity-80">
                  <Music2 className="h-3 w-3" />
                  <span>按住鼠标上下滑动即可扫弦 / 古筝刮奏</span>
                </span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col justify-between">
                {instDef.defaultStrings
                  .slice()
                  .reverse()
                  .map((midi, idx) => {
                    const isActive = activeSet.has(midi) || vibratingString === idx;
                    const jp = midiToJianpu(midi, keySignature);
                    const pluck = () => {
                      if (lastStrumIdxRef.current === idx && isStrummingRef.current) return;
                      lastStrumIdxRef.current = idx;
                      audioEngine.previewNote(track.instrument, midi, 1.1, 0.85);
                      if (isRecording) onRecordLiveNote(midi, 0.5);
                      setVibratingString(idx);
                      setTimeout(() => setVibratingString((cur) => (cur === idx ? null : cur)), 220);
                    };
                    return (
                      <div
                        key={`${midi}_${idx}`}
                        onPointerDown={() => {
                          isStrummingRef.current = true;
                          lastStrumIdxRef.current = -1;
                          pluck();
                        }}
                        onPointerEnter={() => {
                          if (isStrummingRef.current) pluck();
                        }}
                        className="group relative flex flex-1 cursor-pointer items-center"
                      >
                        <span className="w-16 shrink-0 font-mono-num text-[10px] text-[#c9b7a2]/80">
                          {midiToNoteName(midi)} ({jp.accidental}
                          {jp.degree})
                        </span>
                        <div className="relative flex-1">
                          <div
                            className="w-full transition-all"
                            style={{
                              height: isActive ? '2.5px' : '1px',
                              backgroundColor: isActive ? 'var(--accent)' : 'rgba(229, 212, 188, 0.42)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : (
            /* Tactile Flat Hardware 3-Octave Keybed */
            <div className="relative h-full w-full overflow-hidden rounded-[3px] border border-[color:var(--line-strong)] bg-[#0c0d0f]">
              <div className="flex h-full w-full">
                {pianoKeys.whites.map((k) => {
                  const isActive = activeSet.has(k.midi);
                  const isC = k.midi % 12 === 0;
                  const jp = midiToJianpu(k.midi, keySignature);
                  return (
                    <button
                      key={k.midi}
                      type="button"
                      onPointerDown={() => triggerNoteDown(k.midi, `mouse_${k.midi}`)}
                      onPointerUp={() => triggerNoteUp(k.midi, `mouse_${k.midi}`)}
                      onPointerLeave={() => triggerNoteUp(k.midi, `mouse_${k.midi}`)}
                      className="relative flex h-full flex-1 flex-col items-center justify-end border-r border-black/20 pb-1.5 transition-colors last:border-r-0"
                      style={{
                        backgroundColor: isActive ? 'var(--accent)' : '#efede6',
                        color: isActive ? 'var(--accent-ink)' : '#232529',
                      }}
                    >
                      {k.keyCap && (
                        <span className="mb-0.5 font-mono-num text-[9px] font-bold opacity-55">
                          {k.keyCap}
                        </span>
                      )}
                      <span className={`font-mono-num text-[9px] ${isC ? 'font-bold' : 'opacity-65'}`}>
                        {isC ? midiToNoteName(k.midi) : `${jp.accidental}${jp.degree}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              {pianoKeys.blacks.map((k) => {
                const isActive = activeSet.has(k.midi);
                const whitePct = 100 / pianoKeys.whiteCount;
                const leftPct = (k.whiteLeftIndex + 1) * whitePct - whitePct * 0.31;
                const widthPct = whitePct * 0.62;
                return (
                  <button
                    key={k.midi}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      triggerNoteDown(k.midi, `mouse_${k.midi}`);
                    }}
                    onPointerUp={(e) => {
                      e.stopPropagation();
                      triggerNoteUp(k.midi, `mouse_${k.midi}`);
                    }}
                    onPointerLeave={() => triggerNoteUp(k.midi, `mouse_${k.midi}`)}
                    className="absolute top-0 z-10 flex h-[59%] flex-col items-center justify-end rounded-b-[2px] border border-black/80 pb-1.5 shadow-sm transition-colors"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: isActive ? 'var(--accent)' : '#1a1c20',
                      color: isActive ? 'var(--accent-ink)' : '#8d9098',
                    }}
                  >
                    {k.keyCap && <span className="font-mono-num text-[8.5px] font-bold">{k.keyCap}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

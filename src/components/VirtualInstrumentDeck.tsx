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
    <div className="shrink-0 border-t border-slate-800 bg-[#0f141f]">
      {/* Deck Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex items-center gap-1.5 font-semibold text-slate-200 hover:text-amber-300"
          >
            {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            <span>虚拟乐器演奏台</span>
          </button>

          <span
            className="flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-200"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: instDef.accentColor }} />
            <span>{instDef.name}</span>
          </span>

          {!isPercussion && (
            <div className="flex items-center rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSurfaceOverride('keyboard')}
                className={`flex items-center gap-1 rounded-md px-2 py-0.5 transition ${
                  activeSurface === 'keyboard'
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Keyboard className="h-3 w-3" />
                <span>琴键</span>
              </button>
              {hasStrings && (
                <button
                  type="button"
                  onClick={() => setSurfaceOverride('strings')}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 transition ${
                    activeSurface === 'strings'
                      ? 'bg-slate-800 text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>{track.instrument === 'guzheng' ? '古筝刮奏弦' : '拨弦演奏'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isPercussion && activeSurface === 'keyboard' && (
            <div className="flex items-center gap-1 rounded border border-slate-800 bg-slate-950 px-1.5 py-0.5 text-[11px] text-slate-400">
              <span>八度</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.max(24, b - 12))}
                className="rounded px-1.5 hover:bg-slate-800 hover:text-white"
              >
                -
              </button>
              <span className="font-mono-num text-slate-200">{midiToNoteName(octaveBase)}</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.min(72, b + 12))}
                className="rounded px-1.5 hover:bg-slate-800 hover:text-white"
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleRecord}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              isRecording
                ? 'animate-pulse border-rose-500 bg-rose-500/20 text-rose-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-rose-400/60 hover:text-rose-200'
            }`}
            title="开启后弹奏的每个音符将实时录入当前乐器轨的乐谱中"
          >
            <Circle className={`h-2.5 w-2.5 ${isRecording ? 'fill-rose-500 text-rose-500' : 'text-rose-400'}`} />
            <span>{isRecording ? '正在实时录谱...' : '实时弹奏录谱'}</span>
          </button>

          <span className="hidden text-[11px] text-slate-500 xl:inline">
            电脑键盘 {isPercussion ? 'Z~M / ,' : 'Z~M 与 Q~I'} 可直接弹奏
          </span>
        </div>
      </div>

      {/* Interactive Playing Surface */}
      {!collapsed && (
        <div className="h-[138px] select-none px-3 py-2">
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
                    className={`relative flex flex-col items-center justify-center rounded-xl border text-center transition-all ${
                      isHit
                        ? 'scale-[0.96] border-white brightness-125 shadow-lg'
                        : 'border-slate-700/80 bg-[#171f30] hover:border-slate-500'
                    }`}
                    style={{
                      boxShadow: isHit ? `0 0 22px ${pad.color}66` : undefined,
                      background: isHit
                        ? `linear-gradient(145deg, ${pad.color}55, #171f30)`
                        : undefined,
                    }}
                  >
                    <Disc className="mb-1 h-5 w-5" style={{ color: pad.color }} />
                    <span className="text-xs font-semibold text-white">{pad.shortName}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">{pad.name.split(' ')[0]}</span>
                    <span className="absolute top-1.5 right-2 rounded bg-slate-900/90 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                      {pad.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : activeSurface === 'strings' && instDef.defaultStrings ? (
            <div
              className="relative flex h-full flex-col overflow-hidden rounded-xl border border-amber-900/50 bg-gradient-to-r from-[#241610] via-[#341f14] to-[#22150f] px-4 py-1 shadow-inner"
              onPointerUp={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
              onPointerLeave={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
            >
              <div className="pointer-events-none mb-0.5 flex shrink-0 items-center justify-end gap-1 text-[10px] text-amber-200/75">
                <Music2 className="h-3 w-3" />
                <span>按住鼠标上下滑动即可扫弦 / 古筝刮奏</span>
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
                      <span className="w-16 shrink-0 font-mono text-[10px] text-amber-200/75">
                        {midiToNoteName(midi)} ({jp.accidental}
                        {jp.degree})
                      </span>
                      <div className="relative flex-1">
                        <div
                          className={`w-full rounded-full transition-all ${
                            isActive
                              ? 'h-[3px] bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.95)]'
                              : 'h-[1.5px] bg-amber-100/45 group-hover:bg-amber-300/80'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* 3-Octave Interactive Piano Keyboard */
            <div className="relative h-full w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
              {/* White Keys */}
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
                      className={`relative flex h-full flex-1 flex-col items-center justify-end border-r border-slate-300/80 pb-1.5 transition-colors last:border-r-0 ${
                        isActive
                          ? 'bg-gradient-to-b from-amber-200 to-amber-400 text-slate-950'
                          : 'bg-gradient-to-b from-[#f8fafc] to-[#e2e8f0] text-slate-600 hover:from-white hover:to-amber-50'
                      }`}
                    >
                      {k.keyCap && (
                        <span className="mb-0.5 rounded bg-slate-900/10 px-1 font-mono text-[9px] font-bold text-slate-700">
                          {k.keyCap}
                        </span>
                      )}
                      <span className={`text-[9px] font-semibold ${isC ? 'text-slate-950' : 'text-slate-500'}`}>
                        {isC ? midiToNoteName(k.midi) : `${jp.accidental}${jp.degree}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Black Keys Overlay */}
              {pianoKeys.blacks.map((k) => {
                const isActive = activeSet.has(k.midi);
                const whitePct = 100 / pianoKeys.whiteCount;
                const leftPct = (k.whiteLeftIndex + 1) * whitePct - whitePct * 0.32;
                const widthPct = whitePct * 0.64;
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
                    className={`absolute top-0 z-10 flex h-[60%] flex-col items-center justify-end rounded-b-md border border-slate-950 pb-1.5 shadow-md transition-colors ${
                      isActive
                        ? 'bg-gradient-to-b from-amber-500 to-amber-600 text-slate-950'
                        : 'bg-gradient-to-b from-[#252d3d] to-[#0f141e] text-slate-400 hover:from-[#334155] hover:to-[#1e293b]'
                    }`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    {k.keyCap && <span className="font-mono text-[9px] font-bold">{k.keyCap}</span>}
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

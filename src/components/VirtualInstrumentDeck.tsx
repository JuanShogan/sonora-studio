import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Circle, Disc, Keyboard, Music2, Sparkles } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import {
  DRUM_808_PADS,
  DRUM_KIT_PADS,
  INSTRUMENT_MAP,
  LATIN_PERCUSSION_PADS,
  TANGGU_PADS,
} from '../data/instruments';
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
    if (
      track?.instrument === 'guzheng' ||
      track?.instrument === 'harp' ||
      track?.instrument === 'guqin' ||
      track?.instrument === 'kalimba' ||
      track?.instrument === 'handpan'
    ) {
      return 'strings';
    }
    return 'keyboard';
  }, [isPercussion, surfaceOverride, hasStrings, track?.instrument]);

  const drumPads = useMemo(() => {
    if (track?.instrument === 'tanggu') return TANGGU_PADS;
    if (track?.instrument === 'drum_808') return DRUM_808_PADS;
    if (track?.instrument === 'latin_percussion') return LATIN_PERCUSSION_PADS;
    return DRUM_KIT_PADS;
  }, [track?.instrument]);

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
    <div className="syn-card shrink-0 overflow-hidden">
      {/* Deck Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] px-4 py-2 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex items-center gap-1.5 font-semibold text-black hover:opacity-75"
          >
            {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>虚拟演奏台</span>
          </button>

          <span className="flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-2.5 py-0.5 text-[11px] font-medium text-[#18181b]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#76fb91]" />
            <span>{instDef.name}</span>
          </span>

          {!isPercussion && (
            <div className="flex items-center rounded-full bg-[#f2f2f2] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSurfaceOverride('keyboard')}
                className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition ${
                  activeSurface === 'keyboard' ? 'bg-black text-white' : 'text-[#666] hover:text-black'
                }`}
              >
                <Keyboard className="h-3 w-3" />
                <span>琴键</span>
              </button>
              {hasStrings && (
                <button
                  type="button"
                  onClick={() => setSurfaceOverride('strings')}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium transition ${
                    activeSurface === 'strings' ? 'bg-black text-white' : 'text-[#666] hover:text-black'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  <span>
                    {track.instrument === 'guzheng'
                      ? '古筝刮奏弦'
                      : track.instrument === 'guqin'
                        ? '古琴七弦'
                        : track.instrument === 'handpan'
                          ? '手碟音舌'
                          : track.instrument === 'kalimba'
                            ? '卡林巴音片'
                            : '拨弦'}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!isPercussion && activeSurface === 'keyboard' && (
            <div className="flex items-center gap-1 rounded-[9px] border border-[#e8e8e8] bg-[#f8f8f8] px-2 py-0.5 font-mono-num text-[11px] text-[#666]">
              <span>八度</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.max(24, b - 12))}
                className="px-1 text-black hover:opacity-60"
              >
                −
              </button>
              <span className="font-semibold text-black">{midiToNoteName(octaveBase)}</span>
              <button
                type="button"
                onClick={() => setOctaveBase((b) => Math.min(72, b + 12))}
                className="px-1 text-black hover:opacity-60"
              >
                +
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleRecord}
            className={`flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium transition ${
              isRecording
                ? 'bg-[#ef4444] text-white'
                : 'border border-[#e6e6e6] bg-white text-black hover:bg-[#f5f5f5]'
            }`}
            title="开启后弹奏的每个音符将实时录入当前乐器轨"
          >
            <Circle className={`h-2 w-2 ${isRecording ? 'fill-white text-white' : 'fill-[#ef4444] text-[#ef4444]'}`} />
            <span>{isRecording ? '录谱中...' : '弹奏录谱'}</span>
          </button>

          <span className="hidden font-mono-num text-[10px] text-[#8a8d93] xl:inline">
            键盘 {isPercussion ? 'Z–M / ,' : 'Z–M · Q–I'}
          </span>
        </div>
      </div>

      {/* Clean Playing Surface */}
      {!collapsed && (
        <div className="h-[132px] select-none bg-[#fafafa] px-3.5 py-2.5">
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
                    className={`relative flex flex-col items-center justify-center rounded-[12px] border text-center transition-all active:scale-[0.97] ${
                      isHit
                        ? 'border-black bg-black text-white shadow-md'
                        : 'border-[#e8e8e8] bg-white text-black hover:border-black/30 hover:bg-[#f4fff6]'
                    }`}
                  >
                    <span
                      className="absolute top-2 left-2 h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: isHit ? '#76fb91' : '#d4d4d8' }}
                    />
                    <Disc className={`mb-1 h-4 w-4 ${isHit ? 'text-[#76fb91]' : 'text-[#73767d]'}`} />
                    <span className="text-xs font-semibold">{pad.shortName}</span>
                    <span className="mt-0.5 text-[10px] opacity-60">{pad.name.split(' ')[0]}</span>
                    <span className="absolute top-1.5 right-2 font-mono-num text-[9px] opacity-50">
                      {pad.keyHint}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : activeSurface === 'strings' && instDef.defaultStrings ? (
            <div
              className="relative flex h-full flex-col overflow-hidden rounded-[14px] border border-[#cdeed4] bg-gradient-to-r from-[#f7fcf8] via-[#eefbf1] to-[#f7fcf8] px-4 py-1.5"
              onPointerUp={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
              onPointerLeave={() => {
                isStrummingRef.current = false;
                lastStrumIdxRef.current = -1;
              }}
            >
              <div className="pointer-events-none mb-0.5 flex shrink-0 items-center justify-between text-[10px] text-[#4b5563]">
                <span className="font-mono-num font-medium tracking-wider uppercase text-black/55">
                  STRINGS · GLISSANDO
                </span>
                <span className="flex items-center gap-1">
                  <Music2 className="h-3 w-3 text-[#16a34a]" />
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
                        <span className="w-16 shrink-0 font-mono-num text-[10px] font-medium text-[#52525b]">
                          {midiToNoteName(midi)} ({jp.accidental}
                          {jp.degree})
                        </span>
                        <div className="relative flex-1">
                          <div
                            className="w-full rounded-full transition-all"
                            style={{
                              height: isActive ? '2.5px' : '1px',
                              backgroundColor: isActive ? '#16a34a' : 'rgba(10, 10, 10, 0.22)',
                              boxShadow: isActive ? '0 0 8px rgba(118, 251, 145, 0.9)' : undefined,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          ) : (
            /* Crisp Minimalist 3-Octave White & Jet-Black Keybed with Mint Active Glow */
            <div className="relative h-full w-full overflow-hidden rounded-[12px] border border-[#e5e5e5] bg-white">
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
                      className="relative flex h-full flex-1 flex-col items-center justify-end border-r border-[#ebebeb] pb-1.5 transition-colors last:border-r-0 hover:bg-[#f4fff6]"
                      style={{
                        backgroundColor: isActive ? '#76fb91' : '#ffffff',
                        color: '#0a0a0a',
                      }}
                    >
                      {k.keyCap && (
                        <span className="mb-0.5 font-mono-num text-[9px] font-semibold text-[#8a8d93]">
                          {k.keyCap}
                        </span>
                      )}
                      <span className={`font-mono-num text-[9px] ${isC ? 'font-bold text-black' : 'text-[#73767d]'}`}>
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
                    className="absolute top-0 z-10 flex h-[58%] flex-col items-center justify-end rounded-b-[6px] pb-1.5 shadow-sm transition-colors"
                    style={{
                      left: `${leftPct}%`,
                      width: `${widthPct}%`,
                      backgroundColor: isActive ? '#76fb91' : '#141417',
                      color: isActive ? '#000000' : '#a1a1aa',
                      border: isActive ? '1px solid #000000' : '1px solid #000000',
                    }}
                  >
                    {k.keyCap && <span className="font-mono-num text-[8.5px] font-semibold">{k.keyCap}</span>}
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

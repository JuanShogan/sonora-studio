import { InstrumentId, NoteEvent } from '../types/music';

/**
 * 六线谱（TAB）指板映射：MIDI 音高 → 弦号 + 品位的纯函数。
 *
 * 约定：strings 从最低音弦到最高音弦排列，索引 0 是最粗/最低的那根；
 * 渲染时把索引 0 画在最下面（与常规 TAB 一致）。
 */

export interface TabTuning {
  id: string;
  label: string;
  /** 从最低弦到最高弦的空弦 MIDI */
  strings: number[];
}

export const TAB_TUNINGS: Record<string, TabTuning> = {
  guitar: { id: 'guitar', label: '吉他标准音 E–A–D–G–B–E', strings: [40, 45, 50, 55, 59, 64] },
  bass: { id: 'bass', label: '贝斯标准音 E–A–D–G', strings: [28, 33, 38, 43] },
  pipa: { id: 'pipa', label: '琵琶定弦 A–D–E–A', strings: [45, 50, 52, 57] },
  zhongruan: { id: 'zhongruan', label: '中阮定弦 G–D–G–D', strings: [43, 50, 55, 62] },
  ukulele: { id: 'ukulele', label: '尤克里里 G–C–E–A', strings: [67, 60, 64, 69] },
  mandolin: { id: 'mandolin', label: '曼陀林 G–D–A–E', strings: [55, 62, 69, 76] },
  banjo: { id: 'banjo', label: '班卓琴 G–D–G–B–D', strings: [67, 50, 55, 59, 62] },
  shamisen: { id: 'shamisen', label: '三味线本调子 B–E–B', strings: [47, 52, 59] },
  oud: { id: 'oud', label: '乌德琴定弦 D–G–A–D–G–C', strings: [38, 43, 45, 50, 55, 60] },
};

/** 能出 TAB 的乐器（其余乐器回退到吉他标准音，仅作示意） */
export const TAB_INSTRUMENTS: InstrumentId[] = [
  'acoustic_guitar',
  'fingerstyle_guitar',
  'twelve_string_guitar',
  'nylon_guitar',
  'electric_guitar',
  'chorus_electric_guitar',
  'crunch_guitar',
  'muted_guitar',
  'jazz_guitar',
  'overdrive_guitar',
  'metal_guitar',
  'ukulele',
  'banjo',
  'mandolin',
  'electric_bass',
  'pick_bass',
  'fretless_bass',
  'slap_bass',
  'upright_bass',
  'pipa',
  'zhongruan',
  'shamisen',
  'oud',
];

export function tuningForInstrument(instrument: InstrumentId): TabTuning {
  switch (instrument) {
    case 'electric_bass':
    case 'pick_bass':
    case 'fretless_bass':
    case 'slap_bass':
    case 'upright_bass':
      return TAB_TUNINGS.bass;
    case 'pipa':
      return TAB_TUNINGS.pipa;
    case 'zhongruan':
      return TAB_TUNINGS.zhongruan;
    case 'ukulele':
      return TAB_TUNINGS.ukulele;
    case 'mandolin':
      return TAB_TUNINGS.mandolin;
    case 'banjo':
      return TAB_TUNINGS.banjo;
    case 'shamisen':
      return TAB_TUNINGS.shamisen;
    case 'oud':
      return TAB_TUNINGS.oud;
    default:
      return TAB_TUNINGS.guitar;
  }
}

export interface FretPosition {
  /** 弦索引，0 = 最低弦 */
  string: number;
  fret: number;
  midi: number;
}

export interface FretOptions {
  /** 最高允许品位，默认 19 */
  maxFret?: number;
  /** 优先把音放在这一段把位内（前 4 品），默认 5 */
  preferredMaxFret?: number;
}

/** 一个音在指板上的全部可弹位置。 */
export function midiToPositions(
  midi: number,
  tuning: TabTuning,
  maxFret = 19
): FretPosition[] {
  const target = Math.round(midi);
  const out: FretPosition[] = [];
  tuning.strings.forEach((open, string) => {
    const fret = target - open;
    if (fret >= 0 && fret <= maxFret) out.push({ string, fret, midi: target });
  });
  return out;
}

/**
 * 为单个音挑选一个演奏位置：优先低把位，其次低品、再其次偏粗的弦。
 * 超出音域返回 null。
 */
export function assignFret(midi: number, tuning: TabTuning, options: FretOptions = {}): FretPosition | null {
  const maxFret = options.maxFret ?? 19;
  const preferredMaxFret = options.preferredMaxFret ?? 5;
  const candidates = midiToPositions(midi, tuning, maxFret);
  if (candidates.length === 0) return null;

  const inPosition = candidates.filter((c) => c.fret <= preferredMaxFret);
  const pool = inPosition.length > 0 ? inPosition : candidates;

  return [...pool].sort(
    (a, b) => a.fret - b.fret || a.string - b.string
  )[0];
}

export interface TabNote extends FretPosition {
  id: string;
  startBeat: number;
  durationBeats: number;
  /** 同一时刻同弦已有更高优先级的音时为 false */
  playable: boolean;
}

/** 把一轨音符铺到指板上；超出音域的音标记 playable=false。 */
export function buildTabNotes(
  notes: NoteEvent[],
  tuning: TabTuning,
  options: FretOptions = {}
): TabNote[] {
  return [...notes]
    .sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)
    .map((note) => {
      const pos = assignFret(note.midi, tuning, options);
      return {
        id: note.id,
        string: pos?.string ?? -1,
        fret: pos?.fret ?? -1,
        midi: note.midi,
        startBeat: note.startBeat,
        durationBeats: note.durationBeats,
        playable: pos !== null,
      };
    });
}

export interface TabLayoutNote extends TabNote {
  /** 相对小节的横向比例 0..1 */
  x: number;
}

/** 按小节切分并给出横向比例，方便直接渲染。 */
export function layoutTabMeasure(
  tabNotes: TabNote[],
  measureStart: number,
  measureBeats: number
): TabLayoutNote[] {
  const span = Math.max(0.25, measureBeats);
  return tabNotes
    .filter((n) => n.startBeat >= measureStart - 1e-6 && n.startBeat < measureStart + span - 1e-6)
    .map((n) => ({ ...n, x: Math.min(1, Math.max(0, (n.startBeat - measureStart) / span)) }));
}

import { KeySignature } from '../types/music';

export const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const KEY_OPTIONS: { tonic: number; mode: 'major' | 'minor'; label: string; jianpuLabel: string; fifths: number }[] = [
  { tonic: 0, mode: 'major', label: 'C 大调', jianpuLabel: '1=C', fifths: 0 },
  { tonic: 7, mode: 'major', label: 'G 大调', jianpuLabel: '1=G', fifths: 1 },
  { tonic: 2, mode: 'major', label: 'D 大调', jianpuLabel: '1=D', fifths: 2 },
  { tonic: 9, mode: 'major', label: 'A 大调', jianpuLabel: '1=A', fifths: 3 },
  { tonic: 4, mode: 'major', label: 'E 大调', jianpuLabel: '1=E', fifths: 4 },
  { tonic: 5, mode: 'major', label: 'F 大调', jianpuLabel: '1=F', fifths: -1 },
  { tonic: 10, mode: 'major', label: 'Bb 大调', jianpuLabel: '1=bB', fifths: -2 },
  { tonic: 3, mode: 'major', label: 'Eb 大调', jianpuLabel: '1=bE', fifths: -3 },
  { tonic: 9, mode: 'minor', label: 'A 小调', jianpuLabel: '1=C (Am)', fifths: 0 },
  { tonic: 4, mode: 'minor', label: 'E 小调', jianpuLabel: '1=G (Em)', fifths: 1 },
  { tonic: 2, mode: 'minor', label: 'D 小调', jianpuLabel: '1=F (Dm)', fifths: -1 },
  { tonic: 11, mode: 'minor', label: 'B 小调', jianpuLabel: '1=D (Bm)', fifths: 2 },
  { tonic: 7, mode: 'minor', label: 'G 小调', jianpuLabel: '1=bB (Gm)', fifths: -2 },
  { tonic: 0, mode: 'minor', label: 'C 小调', jianpuLabel: '1=bE (Cm)', fifths: -3 },
];

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidiFloat(freq: number): number {
  if (freq <= 0) return 0;
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi: number, useFlat = false): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  const pc = ((clamped % 12) + 12) % 12;
  const names = useFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  return `${names[pc]}${octave}`;
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

export function getKeyInfo(key: KeySignature) {
  const found = KEY_OPTIONS.find((k) => k.tonic === key.tonic && k.mode === key.mode);
  if (found) return found;
  const useFlat = [5, 10, 3, 8, 1].includes(key.tonic);
  const name = (useFlat ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[((key.tonic % 12) + 12) % 12];
  return {
    tonic: key.tonic,
    mode: key.mode,
    label: `${name} ${key.mode === 'major' ? '大调' : '小调'}`,
    jianpuLabel: key.mode === 'major' ? `1=${name}` : `6=${name}`,
    fifths: 0,
  };
}

/**
 * Convert a MIDI pitch to Chinese Jianpu (numbered notation) relative to the key's major tonic.
 * For minor keys, standard Chinese Jianpu uses the relative major as 1 (so minor tonic is 6).
 */
export interface JianpuPitch {
  degree: number; // 1..7
  accidental: '' | '#' | 'b';
  octaveOffset: number; // 0 = middle octave (around C4..B4), +1 = one dot above, -1 = one dot below
}

const MAJOR_SEMITONE_TO_JIANPU: { degree: number; accidental: '' | '#' | 'b' }[] = [
  { degree: 1, accidental: '' },   // 0
  { degree: 1, accidental: '#' },  // 1
  { degree: 2, accidental: '' },   // 2
  { degree: 2, accidental: '#' },  // 3
  { degree: 3, accidental: '' },   // 4
  { degree: 4, accidental: '' },   // 5
  { degree: 4, accidental: '#' },  // 6
  { degree: 5, accidental: '' },   // 7
  { degree: 5, accidental: '#' },  // 8
  { degree: 6, accidental: '' },   // 9
  { degree: 7, accidental: 'b' },  // 10
  { degree: 7, accidental: '' },   // 11
];

export function midiToJianpu(midi: number, key: KeySignature): JianpuPitch {
  const majorTonic = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  // Base tonic near C4 (60): keep base tonic between 55 (G3) and 66 (F#4)
  let baseTonicMidi = 60 + majorTonic;
  if (majorTonic >= 7) {
    baseTonicMidi -= 12;
  }
  const diff = Math.round(midi) - baseTonicMidi;
  const octaveOffset = Math.floor(diff / 12);
  const semitone = ((diff % 12) + 12) % 12;
  const mapped = MAJOR_SEMITONE_TO_JIANPU[semitone];
  return {
    degree: mapped.degree,
    accidental: mapped.accidental,
    octaveOffset,
  };
}

/**
 * Map a MIDI pitch to diatonic staff step (C4 = 28, D4 = 29, ..., B4 = 34, C5 = 35)
 * plus accidental needed relative to the key signature.
 */
export interface StaffPitch {
  diatonicStep: number; // C0 = 0, C4 = 28, E4 = 30 (bottom line of treble clef), G2 = 18 (bottom line of bass clef)
  accidental: '' | '#' | 'b' | 'n';
}

const CHROMATIC_SHARP_MAP: { step: number; acc: '' | '#' }[] = [
  { step: 0, acc: '' },
  { step: 0, acc: '#' },
  { step: 1, acc: '' },
  { step: 1, acc: '#' },
  { step: 2, acc: '' },
  { step: 3, acc: '' },
  { step: 3, acc: '#' },
  { step: 4, acc: '' },
  { step: 4, acc: '#' },
  { step: 5, acc: '' },
  { step: 5, acc: '#' },
  { step: 6, acc: '' },
];

const CHROMATIC_FLAT_MAP: { step: number; acc: '' | 'b' }[] = [
  { step: 0, acc: '' },
  { step: 1, acc: 'b' },
  { step: 1, acc: '' },
  { step: 2, acc: 'b' },
  { step: 2, acc: '' },
  { step: 3, acc: '' },
  { step: 4, acc: 'b' },
  { step: 4, acc: '' },
  { step: 5, acc: 'b' },
  { step: 5, acc: '' },
  { step: 6, acc: 'b' },
  { step: 6, acc: '' },
];

const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

export function midiToStaffPitch(midi: number, key: KeySignature): StaffPitch {
  const info = getKeyInfo(key);
  const fifths = info.fifths;
  const useFlat = fifths < 0;
  const clamped = Math.max(12, Math.min(108, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1; // C4 -> 4
  const pc = ((clamped % 12) + 12) % 12;
  const raw = useFlat ? CHROMATIC_FLAT_MAP[pc] : CHROMATIC_SHARP_MAP[pc];
  const diatonicStep = octave * 7 + raw.step;

  // Determine key signature alteration on this letter (0..6)
  let keyAlt: '' | '#' | 'b' = '';
  if (fifths > 0 && SHARP_ORDER.slice(0, fifths).includes(raw.step)) {
    keyAlt = '#';
  } else if (fifths < 0 && FLAT_ORDER.slice(0, -fifths).includes(raw.step)) {
    keyAlt = 'b';
  }

  let accidental: '' | '#' | 'b' | 'n' = '';
  if (raw.acc !== keyAlt) {
    accidental = raw.acc === '' ? 'n' : raw.acc;
  }

  return { diatonicStep, accidental };
}

/**
 * 一小节折算成多少「四分音符拍」。
 * 4/4 → 4，3/4 → 3，2/4 → 2，6/8 → 3（六个八分音符＝三个四分拍）。
 * 工程内部所有 startBeat / durationBeats 都以四分音符为 1 拍。
 */
export function beatsPerMeasure(ts: { numerator: number; denominator: number }): number {
  const num = Number(ts?.numerator) || 4;
  const den = Number(ts?.denominator) || 4;
  const beats = (num * 4) / den;
  return Number.isFinite(beats) && beats > 0 ? beats : 4;
}

export function formatBeatPosition(beat: number, numerator: number): string {  const safeBeat = Math.max(0, beat);
  const measure = Math.floor(safeBeat / numerator) + 1;
  const beatInBar = Math.floor(safeBeat % numerator) + 1;
  const sub = Math.floor((safeBeat % 1) * 4) + 1;
  return `${String(measure).padStart(2, '0')}:${beatInBar}:${sub}`;
}

export function getScoreTotalBeats(tracks: { notes: { startBeat: number; durationBeats: number }[] }[], numerator: number): number {
  let maxEnd = numerator * 4;
  for (const t of tracks) {
    for (const n of t.notes) {
      const end = n.startBeat + n.durationBeats;
      if (end > maxEnd) maxEnd = end;
    }
  }
  return Math.ceil(maxEnd / numerator) * numerator;
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

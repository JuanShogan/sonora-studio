export type InstrumentCategory = 'modern' | 'classical' | 'folk';

export type InstrumentId =
  | 'grand_piano'
  | 'electric_piano'
  | 'acoustic_guitar'
  | 'electric_guitar'
  | 'electric_bass'
  | 'synth_lead'
  | 'synth_pad'
  | 'drum_kit'
  | 'violin'
  | 'cello'
  | 'flute'
  | 'clarinet'
  | 'harp'
  | 'guzheng'
  | 'dizi'
  | 'pipa'
  | 'erhu'
  | 'bianzhong'
  | 'tanggu';

export interface InstrumentDefinition {
  id: InstrumentId;
  name: string;
  englishName: string;
  category: InstrumentCategory;
  shortLabel: string;
  description: string;
  gmProgram: number;
  isPercussion?: boolean;
  defaultClef: 'treble' | 'bass' | 'grand' | 'percussion';
  range: [number, number]; // [minMidi, maxMidi]
  accentColor: string;
  defaultStrings?: number[]; // MIDI notes for virtual string/pluck mode
}

export interface NoteEvent {
  id: string;
  midi: number;
  startBeat: number;
  durationBeats: number;
  velocity: number; // 0.05..1
}

export interface Track {
  id: string;
  name: string;
  instrument: InstrumentId;
  color: string;
  volume: number; // 0..1
  pan: number; // -1..1
  muted: boolean;
  solo: boolean;
  transpose: number; // semitones
  notes: NoteEvent[];
}

export interface TimeSignature {
  numerator: number;
  denominator: number;
}

export interface KeySignature {
  tonic: number; // 0=C .. 11=B
  mode: 'major' | 'minor';
}

export interface ScoreProject {
  id: string;
  title: string;
  subtitle?: string;
  bpm: number;
  timeSignature: TimeSignature;
  keySignature: KeySignature;
  tracks: Track[];
  sourceAudioName?: string;
}

export type ScoreViewTab = 'pianoroll' | 'jianpu' | 'staff' | 'tab';

export type TranscriptionMode = 'multitrack' | 'piano' | 'melody';

export interface TranscriptionOptions {
  mode: TranscriptionMode;
  sensitivity: number; // 0.15..0.95 (higher = detect softer notes)
  quantizeGrid: 0 | 0.25 | 0.5; // 0=free, 0.25=1/16, 0.5=1/8
  detectDrums: boolean;
  maxPolyphony: number; // 1..5
  minNoteMs: number; // e.g. 75
  bpmOverride?: number;
}

export interface TranscriptionAnalysisMeta {
  durationSeconds: number;
  detectedBpm: number;
  detectedKey: KeySignature;
  totalNotes: number;
  waveformPeaks: number[];
  spectrogramPreview: number[][]; // time x freq buckets (0..1)
  detectedInstrumentHints: { trackName: string; instrument: InstrumentId; reason: string }[];
}

export interface TranscriptionResult {
  project: ScoreProject;
  meta: TranscriptionAnalysisMeta;
}

export type InstrumentCategory = 'modern' | 'classical' | 'folk' | 'electronic';

export type InstrumentId =
  // ===== Modern Band & Jazz (22) =====
  | 'electric_piano'
  | 'wurlitzer_ep'
  | 'clavinet'
  | 'acoustic_guitar'
  | 'twelve_string_guitar'
  | 'nylon_guitar'
  | 'electric_guitar'
  | 'jazz_guitar'
  | 'overdrive_guitar'
  | 'metal_guitar'
  | 'ukulele'
  | 'banjo'
  | 'mandolin'
  | 'electric_bass'
  | 'slap_bass'
  | 'upright_bass'
  | 'harmonica'
  | 'alto_sax'
  | 'tenor_sax'
  | 'hammond_organ'
  | 'accordion'
  | 'drum_kit'
  // ===== Classical Orchestra & Keyboard (26) =====
  | 'grand_piano'
  | 'felt_piano'
  | 'harpsichord'
  | 'celesta'
  | 'pipe_organ'
  | 'violin'
  | 'viola'
  | 'cello'
  | 'string_ensemble'
  | 'pizzicato_strings'
  | 'flute'
  | 'clarinet'
  | 'oboe'
  | 'bassoon'
  | 'trumpet'
  | 'french_horn'
  | 'trombone'
  | 'tuba'
  | 'brass_section'
  | 'harp'
  | 'marimba'
  | 'xylophone'
  | 'vibraphone'
  | 'music_box'
  | 'tubular_bells'
  | 'timpani'
  // ===== Chinese Folk & World (23) =====
  | 'guzheng'
  | 'guqin'
  | 'pipa'
  | 'zhongruan'
  | 'yangqin'
  | 'dizi'
  | 'xiao'
  | 'shakuhachi'
  | 'hulusi'
  | 'bawu'
  | 'suona'
  | 'sheng'
  | 'erhu'
  | 'matouqin'
  | 'pan_flute'
  | 'ocarina'
  | 'sitar'
  | 'bianzhong'
  | 'tanggu'
  | 'kalimba'
  | 'handpan'
  | 'steel_drums'
  | 'latin_percussion'
  // ===== Electronic, Synth & Vocals (17) =====
  | 'lead_vocal_soprano'
  | 'lead_vocal_tenor'
  | 'choir_pad'
  | 'lofi_keys'
  | 'synth_lead'
  | 'synth_supersaw'
  | 'synth_pluck'
  | 'synth_brass'
  | 'synth_pad'
  | 'synth_warm_pad'
  | 'glass_pad'
  | 'synth_fm_bell'
  | 'synth_sub_bass'
  | 'synth_reese_bass'
  | 'synth_acid_bass'
  | 'chiptune_lead'
  | 'drum_808';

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

/** 原声轨：直接回放上传音频（不做时间伸缩），与节拍网格对齐 */
export interface AudioClipSource {
  id: string;
  name: string;
  durationSeconds: number;
  sampleRate: number;
  /** 在时间线上的起始拍 */
  startBeat: number;
  /** 从原音频哪一秒开始播放（与扒谱首拍零点对齐） */
  trimStartSec?: number;
  /** 额外增益 0..2 */
  gain: number;
}

export type TrackKind = 'instrument' | 'audio';

export interface Track {
  id: string;
  name: string;
  kind?: TrackKind;
  audio?: AudioClipSource;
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

export type TranscriptionEngine = 'neural' | 'dsp';

export type TranscriptionPitchRange = 'full' | 'vocal' | 'guitar' | 'bass';

export interface TranscriptionOptions {
  engine?: TranscriptionEngine; // default 'neural' in UI, 'dsp' in pure DSP calls
  mode: TranscriptionMode;
  sensitivity: number; // 0.15..0.95 (higher = detect softer notes)
  quantizeGrid: 0 | 0.25 | 0.5; // 0=free, 0.25=1/16, 0.5=1/8
  detectDrums: boolean;
  maxPolyphony: number; // 1..6
  minNoteMs: number; // e.g. 70
  pitchRange?: TranscriptionPitchRange; // focus frequency range
  bpmOverride?: number;
}

export interface TranscriptionAnalysisMeta {
  durationSeconds: number;
  detectedBpm: number;
  detectedKey: KeySignature;
  totalNotes: number;
  waveformPeaks: number[];
  spectrogramPreview: number[][]; // time x freq buckets (0..1)
  detectedInstrumentHints: {
    trackName: string;
    instrument: InstrumentId;
    reason: string;
    alternatives?: InstrumentId[];
  }[];
  engineUsed?: TranscriptionEngine;
  audioTrimStartSec?: number;
  tuningOffsetCents?: number;
  fallbackReason?: string;
}

export interface TranscriptionResult {
  project: ScoreProject;
  meta: TranscriptionAnalysisMeta;
}

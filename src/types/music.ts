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
  | 'drum_808'
  // ===== Extended Timbres (20) =====
  | 'soft_string_pad'
  | 'analog_string_machine'
  | 'choir_aah'
  | 'vocal_oh_pad'
  | 'bowed_glass'
  | 'tape_piano'
  | 'rhodes_pad'
  | 'bass_flute'
  | 'duduk'
  | 'bansuri'
  | 'hammered_dulcimer'
  | 'autoharp'
  | 'harp_harmonics'
  | 'singing_bowl'
  | 'waterphone'
  | 'wind_chimes'
  | 'kalimba_soft'
  | 'ambient_drone'
  | 'dark_pad'
  | 'sub_drone'
  // ===== Expanded Genre & World Timbres (38) =====
  // Keyboards (4)
  | 'bright_pop_piano'
  | 'upright_piano'
  | 'honky_tonk_piano'
  | 'dx7_ep'
  // Guitars & Basses (7)
  | 'fingerstyle_guitar'
  | 'chorus_electric_guitar'
  | 'crunch_guitar'
  | 'muted_guitar'
  | 'pick_bass'
  | 'fretless_bass'
  | 'bass_808_glide'
  // Vocals (4)
  | 'pop_female_vocal'
  | 'pop_male_vocal'
  | 'vocal_alto_hum'
  | 'vocal_chop_lead'
  // Orchestra, Winds & Percussion Mallets (9)
  | 'chamber_strings'
  | 'staccato_strings'
  | 'contrabass'
  | 'piccolo'
  | 'english_horn'
  | 'muted_trumpet'
  | 'soprano_sax'
  | 'glockenspiel'
  | 'bandoneon'
  // Folk & World (5)
  | 'koto'
  | 'shamisen'
  | 'oud'
  | 'bagpipes'
  | 'irish_whistle'
  // Modern Electronic (5)
  | 'future_bass_chord'
  | 'phonk_cowbell'
  | 'synth_arp_bell'
  | 'synth_moog_bass'
  | 'chiptune_square'
  // Percussion Kits (4)
  | 'drum_edm_909'
  | 'drum_jazz_brush'
  | 'drum_lofi_vinyl'
  | 'drum_orchestral_taiko'
  // ===== Epic Chinese Symphonic & Cinematic Timbres (6) =====
  | 'jinghu'
  | 'war_horn'
  | 'cinematic_braam'
  | 'epic_choir'
  | 'hybrid_epic_bass'
  | 'chinese_war_drums'
  // ===== Modern Warfare Middle Eastern & Tactical Industrial Timbres (5) =====
  | 'kamancheh'
  | 'mizmar'
  | 'electric_cello'
  | 'tactical_pulse_synth'
  | 'drum_industrial_war';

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

/** 1/3 倍频程频段电平 */
export interface ToneBandLevel {
  hz: number;
  db: number;
}

/** 从原始音频提取出的音色画像（母带匹配的目标） */
export interface SourceToneProfile {
  bands: ToneBandLevel[];
  loudnessCurveDb: number[];
  loudnessHopSec: number;
  loudnessRangeDb: number;
  crestDb: number;
  peakDb: number;
  rmsDb: number;
  stereoCorrelation: number;
  sideMidRatio: number;
  centroidHz: number;
  highBandRatio: number;
  effectiveBandLimitHz: number;
}

export interface MasteringBand {
  hz: number;
  gainDb: number;
  q: number;
}

/** 可随工程保存/读取的母带参数 */
export interface MasteringSettings {
  eqBands: MasteringBand[];
  lowCutHz: number;
  width: number;
  loudnessCurveDb: number[];
  loudnessHopSec: number;
  loudnessDepth: number;
  outputGainDb: number;
  limiterCeilingDb: number;
  source: 'measured' | 'reference';
  spectralErrorDb?: number;
  /** 响度曲线对应原曲时间轴；beat 0 对应的原曲秒数 */
  sourceOffsetSec?: number;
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
  /** 音色匹配母带参数（导入音频扒谱后自动生成） */
  mastering?: MasteringSettings;
  /** 母带是用原曲音色画像匹配出来的，这个画像也存下来方便复现与 A/B */
  toneProfile?: SourceToneProfile;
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
    volumes?: Partial<Record<InstrumentId, number>>;
    initialVolume?: number;
  }[];
  engineUsed?: TranscriptionEngine;
  audioTrimStartSec?: number;
  tuningOffsetCents?: number;
  fallbackReason?: string;
  /** 原曲音色画像（母带匹配依据） */
  toneProfile?: SourceToneProfile;
  /** 母带匹配效果描述，直接展示在 UI 上 */
  masteringSummary?: string;
}

export interface TranscriptionResult {
  project: ScoreProject;
  meta: TranscriptionAnalysisMeta;
}

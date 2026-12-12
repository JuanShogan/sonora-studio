import { InstrumentId, KeySignature } from '../types/music';

export interface NoteTimbreMetrics {
  midi: number;
  startSec: number;
  durationSec: number;
  velocity: number;
  avgCentroidHz: number;
  attackSharpness: number;
  rolloffHz?: number;
  flatness?: number;
  sustainRatio?: number;
  oddRatio?: number;
  upperHarmRatio?: number;
  vibratoCents?: number;
}

export interface TrackTimbreProfile {
  avgMidi: number;
  minMidi: number;
  maxMidi: number;
  avgCentroidHz: number;
  avgRolloffHz: number;
  avgFlatness: number;
  avgAttack: number;
  avgSustain: number;
  avgOddRatio: number;
  avgUpperHarmRatio: number;
  avgVibratoCents: number;
  avgDurSec: number;
  pentatonicRatio: number;
  percussiveRatio: number;
  polyphonyDensity: number; // average simultaneous notes (>1.4 = chordal)
  noteCount: number;
}

export interface DrumTimbreFeatures {
  percussiveRatio: number;
  subKickTailRatio: number; // high = booming 808 sub kick
  midHandDrumRatio: number; // high = conga / bongo / woodblock
  highHatRatio: number;
  pentatonicRatio: number;
  punchKickRatio?: number; // high = punchy 909 / rock kick
  brushNoiseRatio?: number; // high = wire brush / sizzle ride swish
  lofiDarkRatio?: number; // high = warm dark rolled-off lo-fi drums
  epicLowBoomRatio?: number; // high = massive taiko / cinematic sub boom
  percCentroidHz?: number;
  bpm?: number;
  leadHint?: InstrumentId;
}

export interface InstrumentMatchResult {
  instrument: InstrumentId;
  reason: string;
  alternatives: InstrumentId[];
}

export type TrackRole = 'melody' | 'harmony' | 'bass' | 'piano';

export type AutoMatchTier = 'core' | 'contextual' | 'specialty';

interface AcousticPrototype {
  id: InstrumentId;
  roles: TrackRole[];
  midiRange: [number, number];
  centroid: number; // normalized 0..1 (300..4000 Hz)
  rolloff: number; // normalized 0..1 (800..6500 Hz)
  flatness: number; // normalized 0..1 (0..0.35)
  attack: number; // 0..1 (soft..sharp)
  sustain: number; // 0..1 (percussive decay..held sustain)
  upperHarm: number; // 0..1 (pure sine..rich harmonics)
  oddBias: number; // 0..1 (even..odd heavy)
  vibrato: number; // 0..1 (0..35 cents)
  folkOnly?: boolean;
  nichePenalty?: number;
  reason: string;
}

/**
 * Core mainstream instruments eligible for default automatic assignment without conservatism penalty.
 * All 138 melodic instruments remain available for manual selection and Top-3 alternatives,
 * while specialty/exotic timbres are prevented from being randomly forced onto ordinary songs.
 */
const CORE_AUTO_INSTRUMENTS = new Set<InstrumentId>([
  // Keyboards
  'grand_piano',
  'bright_pop_piano',
  'upright_piano',
  'felt_piano',
  'electric_piano',
  'dx7_ep',
  // Guitars
  'acoustic_guitar',
  'fingerstyle_guitar',
  'nylon_guitar',
  'electric_guitar',
  'jazz_guitar',
  'crunch_guitar',
  'overdrive_guitar',
  'metal_guitar',
  // Vocals
  'lead_vocal_soprano',
  'pop_female_vocal',
  'lead_vocal_tenor',
  'pop_male_vocal',
  // Strings
  'violin',
  'cello',
  'string_ensemble',
  'chamber_strings',
  'soft_string_pad',
  // Mainstream winds & brass
  'flute',
  'clarinet',
  'alto_sax',
  'tenor_sax',
  'trumpet',
  // Mainstream basses
  'electric_bass',
  'pick_bass',
  'upright_bass',
  'synth_sub_bass',
  // Mainstream synths
  'synth_lead',
  'synth_supersaw',
  'synth_pluck',
  'synth_pad',
  'synth_warm_pad',
]);

/**
 * Contextual instruments: unlocked cleanly when the track's style/register/pentatonic cues clearly support them.
 */
const CONTEXTUAL_AUTO_INSTRUMENTS = new Set<InstrumentId>([
  'wurlitzer_ep',
  'lofi_keys',
  'hammond_organ',
  'pipe_organ',
  'twelve_string_guitar',
  'chorus_electric_guitar',
  'muted_guitar',
  'ukulele',
  'harp',
  'choir_pad',
  'choir_aah',
  'viola',
  'contrabass',
  'staccato_strings',
  'pizzicato_strings',
  'oboe',
  'french_horn',
  'trombone',
  'brass_section',
  'soprano_sax',
  'marimba',
  'vibraphone',
  'celesta',
  'slap_bass',
  'fretless_bass',
  'future_bass_chord',
  'synth_brass',
  'synth_arp_bell',
  'chiptune_lead',
  'chiptune_square',
  // Core pentatonic Chinese folk
  'guzheng',
  'guqin',
  'pipa',
  'zhongruan',
  'dizi',
  'xiao',
  'erhu',
]);

/** Self-contained polyphonic instruments that frequently play melody + harmony + bass alone */
export const SOLO_POLYPHONIC_INSTRUMENTS = new Set<InstrumentId>([
  'grand_piano',
  'bright_pop_piano',
  'upright_piano',
  'felt_piano',
  'electric_piano',
  'dx7_ep',
  'acoustic_guitar',
  'fingerstyle_guitar',
  'nylon_guitar',
  'electric_guitar',
  'jazz_guitar',
  'harp',
  'guzheng',
  'guqin',
  'pipa',
]);

export function getAutoMatchTier(id: InstrumentId): AutoMatchTier {
  if (CORE_AUTO_INSTRUMENTS.has(id)) return 'core';
  if (CONTEXTUAL_AUTO_INSTRUMENTS.has(id)) return 'contextual';
  return 'specialty';
}

/**
 * Measures normalized acoustic similarity between two split tracks (0 = identical timbre, 1+ = very different).
 * Used to detect when melody, harmony, and bass actually come from the same solo polyphonic instrument.
 */
export function timbreProfileDistance(a: TrackTimbreProfile, b: TrackTimbreProfile): number {
  if (a.noteCount === 0 || b.noteCount === 0) return 1;
  const dAtt = (clamp01(a.avgAttack) - clamp01(b.avgAttack)) * 1.4;
  const dSus = (clamp01(a.avgSustain) - clamp01(b.avgSustain)) * 1.5;
  const dFlat = (clamp01(a.avgFlatness / 0.35) - clamp01(b.avgFlatness / 0.35)) * 1.1;
  const dVib = (clamp01(a.avgVibratoCents / 35) - clamp01(b.avgVibratoCents / 35)) * 1.4;
  const dHarm = (clamp01(a.avgUpperHarmRatio) - clamp01(b.avgUpperHarmRatio)) * 0.9;
  const dCent = (clamp01((a.avgCentroidHz - 300) / 3700) - clamp01((b.avgCentroidHz - 300) / 3700)) * 0.75;
  return Math.sqrt(
    dAtt * dAtt + dSus * dSus + dFlat * dFlat + dVib * dVib + dHarm * dHarm + dCent * dCent
  );
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const PROTOTYPES: AcousticPrototype[] = [
  // ===== Keyboards & Pianos (17) =====
  {
    id: 'grand_piano',
    roles: ['melody', 'harmony', 'piano', 'bass'],
    midiRange: [24, 100],
    centroid: 0.34,
    rolloff: 0.4,
    flatness: 0.14,
    attack: 0.72,
    sustain: 0.48,
    upperHarm: 0.54,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '均衡瞬态起音、宽广音域与自然衰减，匹配音乐会三角钢琴',
  },
  {
    id: 'bright_pop_piano',
    roles: ['melody', 'harmony', 'piano', 'bass'],
    midiRange: [24, 104],
    centroid: 0.49,
    rolloff: 0.54,
    flatness: 0.14,
    attack: 0.8,
    sustain: 0.46,
    upperHarm: 0.7,
    oddBias: 0.5,
    vibrato: 0.06,
    reason: '清亮高瞬态琴槌泛音与穿透力质感，匹配明亮流行钢琴',
  },
  {
    id: 'upright_piano',
    roles: ['melody', 'harmony', 'piano', 'bass'],
    midiRange: [28, 94],
    centroid: 0.27,
    rolloff: 0.31,
    flatness: 0.18,
    attack: 0.66,
    sustain: 0.44,
    upperHarm: 0.45,
    oddBias: 0.54,
    vibrato: 0.11,
    reason: '木质琴箱温暖共鸣与微弱拍频质感，匹配复古立式钢琴',
  },
  {
    id: 'honky_tonk_piano',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [30, 96],
    centroid: 0.54,
    rolloff: 0.6,
    flatness: 0.26,
    attack: 0.84,
    sustain: 0.38,
    upperHarm: 0.74,
    oddBias: 0.5,
    vibrato: 0.22,
    nichePenalty: 0.14,
    reason: '明显双弦拍频与钉槌清脆质感，匹配酒馆失谐钢琴',
  },
  {
    id: 'felt_piano',
    roles: ['melody', 'harmony', 'piano', 'bass'],
    midiRange: [28, 96],
    centroid: 0.18,
    rolloff: 0.22,
    flatness: 0.12,
    attack: 0.56,
    sustain: 0.5,
    upperHarm: 0.36,
    oddBias: 0.56,
    vibrato: 0.08,
    reason: '柔和温暖泛音与细腻触键瞬态，匹配毡布柔音钢琴',
  },
  {
    id: 'tape_piano',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [28, 94],
    centroid: 0.2,
    rolloff: 0.22,
    flatness: 0.16,
    attack: 0.48,
    sustain: 0.52,
    upperHarm: 0.28,
    oddBias: 0.54,
    vibrato: 0.28,
    reason: '温暖磁带低通与轻微抖晃调制，匹配磁带暖钢琴',
  },
  {
    id: 'electric_piano',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [36, 90],
    centroid: 0.26,
    rolloff: 0.3,
    flatness: 0.11,
    attack: 0.62,
    sustain: 0.52,
    upperHarm: 0.34,
    oddBias: 0.55,
    vibrato: 0.14,
    reason: '温润铃音音叉泛音与舒缓延音，匹配电钢琴 Rhodes',
  },
  {
    id: 'wurlitzer_ep',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [40, 88],
    centroid: 0.42,
    rolloff: 0.46,
    flatness: 0.2,
    attack: 0.7,
    sustain: 0.48,
    upperHarm: 0.56,
    oddBias: 0.52,
    vibrato: 0.16,
    reason: '中频微颗粒咬合感键盘特征，匹配复古电钢 Wurlitzer',
  },
  {
    id: 'dx7_ep',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [38, 96],
    centroid: 0.46,
    rolloff: 0.5,
    flatness: 0.1,
    attack: 0.78,
    sustain: 0.54,
    upperHarm: 0.6,
    oddBias: 0.48,
    vibrato: 0.12,
    reason: '晶莹金属调频音叉泛音与 80s 光泽，匹配 DX7 晶莹 FM 电钢',
  },
  {
    id: 'rhodes_pad',
    roles: ['harmony', 'piano'],
    midiRange: [34, 88],
    centroid: 0.24,
    rolloff: 0.28,
    flatness: 0.12,
    attack: 0.42,
    sustain: 0.76,
    upperHarm: 0.32,
    oddBias: 0.54,
    vibrato: 0.18,
    reason: '电钢音叉长尾和声与柔缓颤音，匹配电钢和声铺底',
  },
  {
    id: 'lofi_keys',
    roles: ['harmony', 'piano'],
    midiRange: [42, 84],
    centroid: 0.16,
    rolloff: 0.18,
    flatness: 0.18,
    attack: 0.45,
    sustain: 0.55,
    upperHarm: 0.26,
    oddBias: 0.55,
    vibrato: 0.24,
    reason: '暖暗低通与轻微磁带音高起伏，匹配 Lo-Fi 磁带键盘',
  },
  {
    id: 'clavinet',
    roles: ['melody', 'harmony'],
    midiRange: [38, 88],
    centroid: 0.62,
    rolloff: 0.68,
    flatness: 0.22,
    attack: 0.92,
    sustain: 0.26,
    upperHarm: 0.78,
    oddBias: 0.52,
    vibrato: 0.04,
    reason: '极锐电磁拨弦瞬态与 Funk 切分颗粒，匹配放克电键 Clavinet',
  },
  {
    id: 'harpsichord',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [40, 88],
    centroid: 0.72,
    rolloff: 0.78,
    flatness: 0.22,
    attack: 0.92,
    sustain: 0.32,
    upperHarm: 0.84,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '极锐拨弦瞬态与高频金属泛音，匹配巴洛克大键琴',
  },
  {
    id: 'hammond_organ',
    roles: ['melody', 'harmony'],
    midiRange: [40, 90],
    centroid: 0.46,
    rolloff: 0.5,
    flatness: 0.12,
    attack: 0.65,
    sustain: 0.92,
    upperHarm: 0.62,
    oddBias: 0.56,
    vibrato: 0.26,
    reason: '平稳长延音与丰富拉杆谐波，匹配爵士风琴 B3',
  },
  {
    id: 'pipe_organ',
    roles: ['harmony', 'piano'],
    midiRange: [28, 92],
    centroid: 0.48,
    rolloff: 0.58,
    flatness: 0.15,
    attack: 0.46,
    sustain: 0.96,
    upperHarm: 0.72,
    oddBias: 0.54,
    vibrato: 0.05,
    reason: '宽广音域与宏伟无衰减长延音，匹配教堂管风琴',
  },
  {
    id: 'accordion',
    roles: ['melody', 'harmony'],
    midiRange: [44, 86],
    centroid: 0.5,
    rolloff: 0.56,
    flatness: 0.2,
    attack: 0.52,
    sustain: 0.88,
    upperHarm: 0.68,
    oddBias: 0.52,
    vibrato: 0.32,
    reason: '双簧拍频与风箱延音，匹配法式手风琴',
  },
  {
    id: 'bandoneon',
    roles: ['melody', 'harmony'],
    midiRange: [40, 84],
    centroid: 0.48,
    rolloff: 0.54,
    flatness: 0.22,
    attack: 0.58,
    sustain: 0.86,
    upperHarm: 0.72,
    oddBias: 0.58,
    vibrato: 0.16,
    reason: '锐利双簧张力与中频戏剧共鸣，匹配探戈班多钮手风琴',
  },

  // ===== Guitars & Plucked (17) =====
  {
    id: 'acoustic_guitar',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [40, 82],
    centroid: 0.48,
    rolloff: 0.54,
    flatness: 0.24,
    attack: 0.84,
    sustain: 0.35,
    upperHarm: 0.64,
    oddBias: 0.52,
    vibrato: 0.1,
    reason: '清晰钢弦拨奏起音与木箱衰减，匹配原声木吉他',
  },
  {
    id: 'fingerstyle_guitar',
    roles: ['melody', 'harmony', 'piano'],
    midiRange: [40, 82],
    centroid: 0.4,
    rolloff: 0.45,
    flatness: 0.18,
    attack: 0.76,
    sustain: 0.4,
    upperHarm: 0.56,
    oddBias: 0.52,
    vibrato: 0.12,
    reason: '温润指弹拨弦颗粒感与木箱中低频共鸣，匹配指弹原声吉他',
  },
  {
    id: 'twelve_string_guitar',
    roles: ['harmony'],
    midiRange: [42, 82],
    centroid: 0.58,
    rolloff: 0.66,
    flatness: 0.25,
    attack: 0.84,
    sustain: 0.4,
    upperHarm: 0.74,
    oddBias: 0.48,
    vibrato: 0.12,
    reason: '高频闪烁双弦扫弦质感，匹配十二弦民谣吉他',
  },
  {
    id: 'nylon_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [40, 80],
    centroid: 0.3,
    rolloff: 0.34,
    flatness: 0.18,
    attack: 0.7,
    sustain: 0.34,
    upperHarm: 0.42,
    oddBias: 0.54,
    vibrato: 0.12,
    reason: '温暖柔和尼龙拨弦颗粒感，匹配尼龙古典吉他',
  },
  {
    id: 'electric_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [42, 86],
    centroid: 0.52,
    rolloff: 0.56,
    flatness: 0.22,
    attack: 0.78,
    sustain: 0.48,
    upperHarm: 0.62,
    oddBias: 0.5,
    vibrato: 0.18,
    reason: '清亮单线圈拾音器与适度延音，匹配清音电吉他',
  },
  {
    id: 'chorus_electric_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [44, 86],
    centroid: 0.56,
    rolloff: 0.62,
    flatness: 0.22,
    attack: 0.74,
    sustain: 0.54,
    upperHarm: 0.66,
    oddBias: 0.5,
    vibrato: 0.3,
    reason: '清透单线圈叠合宽立体声合唱调制，匹配合唱清音吉他',
  },
  {
    id: 'crunch_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [40, 84],
    centroid: 0.55,
    rolloff: 0.6,
    flatness: 0.3,
    attack: 0.76,
    sustain: 0.64,
    upperHarm: 0.68,
    oddBias: 0.52,
    vibrato: 0.18,
    reason: '英伦轻过载电子管颗粒与强力和弦质感，匹配轻过载节奏吉他',
  },
  {
    id: 'muted_guitar',
    roles: ['harmony', 'melody'],
    midiRange: [42, 80],
    centroid: 0.34,
    rolloff: 0.36,
    flatness: 0.28,
    attack: 0.9,
    sustain: 0.16,
    upperHarm: 0.44,
    oddBias: 0.54,
    vibrato: 0.04,
    reason: '极短手掌制音颗粒感与切分律动，匹配闷音切分吉他',
  },
  {
    id: 'jazz_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [42, 82],
    centroid: 0.25,
    rolloff: 0.28,
    flatness: 0.14,
    attack: 0.66,
    sustain: 0.44,
    upperHarm: 0.38,
    oddBias: 0.54,
    vibrato: 0.14,
    reason: '醇厚圆润的中低频电吉他音色，匹配爵士空心吉他',
  },
  {
    id: 'overdrive_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [40, 86],
    centroid: 0.68,
    rolloff: 0.74,
    flatness: 0.44,
    attack: 0.74,
    sustain: 0.74,
    upperHarm: 0.86,
    oddBias: 0.54,
    vibrato: 0.28,
    reason: '高饱和高频谐波与长延音颗粒，匹配摇滚失真吉他',
  },
  {
    id: 'metal_guitar',
    roles: ['melody', 'harmony'],
    midiRange: [38, 84],
    centroid: 0.78,
    rolloff: 0.85,
    flatness: 0.56,
    attack: 0.82,
    sustain: 0.78,
    upperHarm: 0.92,
    oddBias: 0.56,
    vibrato: 0.22,
    reason: '重度高增益失真频谱密度，匹配金属高增益吉他',
  },
  {
    id: 'ukulele',
    roles: ['melody', 'harmony'],
    midiRange: [60, 88],
    centroid: 0.52,
    rolloff: 0.54,
    flatness: 0.22,
    attack: 0.84,
    sustain: 0.24,
    upperHarm: 0.52,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '高音区轻快短促尼龙拨弦，匹配尤克里里',
  },
  {
    id: 'banjo',
    roles: ['melody', 'harmony'],
    midiRange: [50, 84],
    centroid: 0.66,
    rolloff: 0.7,
    flatness: 0.26,
    attack: 0.94,
    sustain: 0.2,
    upperHarm: 0.76,
    oddBias: 0.52,
    vibrato: 0.04,
    reason: '紧凑羊皮鼓面鼻音与极脆短弹拨瞬态，匹配乡村班卓琴',
  },
  {
    id: 'mandolin',
    roles: ['melody', 'harmony'],
    midiRange: [55, 92],
    centroid: 0.64,
    rolloff: 0.72,
    flatness: 0.24,
    attack: 0.9,
    sustain: 0.26,
    upperHarm: 0.74,
    oddBias: 0.48,
    vibrato: 0.14,
    reason: '高音区亮丽双弦弹拨颗粒，匹配曼陀林',
  },
  {
    id: 'harp',
    roles: ['melody', 'harmony'],
    midiRange: [42, 92],
    centroid: 0.34,
    rolloff: 0.38,
    flatness: 0.12,
    attack: 0.76,
    sustain: 0.48,
    upperHarm: 0.42,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '纯净清透长余韵拨弦特征，匹配交响竖琴',
  },
  {
    id: 'harp_harmonics',
    roles: ['melody', 'harmony'],
    midiRange: [60, 100],
    centroid: 0.54,
    rolloff: 0.56,
    flatness: 0.08,
    attack: 0.72,
    sustain: 0.58,
    upperHarm: 0.26,
    oddBias: 0.48,
    vibrato: 0.04,
    nichePenalty: 0.1,
    reason: '高音区纯净玻璃光泽泛音，匹配竖琴泛音',
  },
  {
    id: 'autoharp',
    roles: ['harmony'],
    midiRange: [44, 86],
    centroid: 0.46,
    rolloff: 0.52,
    flatness: 0.2,
    attack: 0.72,
    sustain: 0.56,
    upperHarm: 0.58,
    oddBias: 0.5,
    vibrato: 0.08,
    reason: '多弦整扫层叠纤维感余韵，匹配自动竖琴',
  },

  // ===== Solo Vocals & Choir (9) =====
  {
    id: 'lead_vocal_soprano',
    roles: ['melody'],
    midiRange: [56, 88],
    centroid: 0.42,
    rolloff: 0.46,
    flatness: 0.34,
    attack: 0.28,
    sustain: 0.76,
    upperHarm: 0.52,
    oddBias: 0.5,
    vibrato: 0.72,
    reason: '检测到自然揉弦、气息与高音元音共振峰，匹配独唱女声',
  },
  {
    id: 'pop_female_vocal',
    roles: ['melody'],
    midiRange: [55, 90],
    centroid: 0.56,
    rolloff: 0.6,
    flatness: 0.36,
    attack: 0.36,
    sustain: 0.72,
    upperHarm: 0.64,
    oddBias: 0.48,
    vibrato: 0.52,
    reason: '清澈现代流行高音区共振峰与细腻气声，匹配流行清澈女声',
  },
  {
    id: 'lead_vocal_tenor',
    roles: ['melody'],
    midiRange: [44, 72],
    centroid: 0.3,
    rolloff: 0.36,
    flatness: 0.32,
    attack: 0.28,
    sustain: 0.76,
    upperHarm: 0.48,
    oddBias: 0.52,
    vibrato: 0.66,
    reason: '检测到中低音区人声共振峰与持续滑音颤音，匹配温暖男声',
  },
  {
    id: 'pop_male_vocal',
    roles: ['melody'],
    midiRange: [43, 78],
    centroid: 0.39,
    rolloff: 0.45,
    flatness: 0.34,
    attack: 0.34,
    sustain: 0.74,
    upperHarm: 0.56,
    oddBias: 0.5,
    vibrato: 0.5,
    reason: '磁性胸腔共鸣与流行男声咬字起音，匹配流行磁性男声',
  },
  {
    id: 'vocal_alto_hum',
    roles: ['melody', 'harmony'],
    midiRange: [48, 78],
    centroid: 0.22,
    rolloff: 0.24,
    flatness: 0.22,
    attack: 0.22,
    sustain: 0.8,
    upperHarm: 0.28,
    oddBias: 0.58,
    vibrato: 0.38,
    reason: '温暖闭口鼻腔共鸣与柔和呼吸感，匹配温暖女中音哼唱',
  },
  {
    id: 'vocal_chop_lead',
    roles: ['melody'],
    midiRange: [55, 92],
    centroid: 0.64,
    rolloff: 0.68,
    flatness: 0.3,
    attack: 0.86,
    sustain: 0.36,
    upperHarm: 0.72,
    oddBias: 0.5,
    vibrato: 0.12,
    reason: '高频元音切片与极快电音门控包络，匹配电音人声切片',
  },
  {
    id: 'choir_pad',
    roles: ['harmony'],
    midiRange: [46, 86],
    centroid: 0.36,
    rolloff: 0.4,
    flatness: 0.3,
    attack: 0.16,
    sustain: 0.9,
    upperHarm: 0.5,
    oddBias: 0.5,
    vibrato: 0.44,
    reason: '柔缓起音与人声元音和声铺底，匹配空灵人声合唱',
  },
  {
    id: 'choir_aah',
    roles: ['harmony'],
    midiRange: [42, 84],
    centroid: 0.4,
    rolloff: 0.44,
    flatness: 0.28,
    attack: 0.18,
    sustain: 0.92,
    upperHarm: 0.54,
    oddBias: 0.5,
    vibrato: 0.32,
    reason: '温暖宽广多声部 Ah 元音共振峰，匹配人声合唱 Ah',
  },
  {
    id: 'vocal_oh_pad',
    roles: ['harmony'],
    midiRange: [36, 78],
    centroid: 0.22,
    rolloff: 0.24,
    flatness: 0.24,
    attack: 0.14,
    sustain: 0.92,
    upperHarm: 0.34,
    oddBias: 0.54,
    vibrato: 0.24,
    reason: '柔和暗沉 Oh 元音持续鼻咽共鸣，匹配人声长音 Oh',
  },

  // ===== Orchestral Strings (9) =====
  {
    id: 'violin',
    roles: ['melody'],
    midiRange: [55, 96],
    centroid: 0.56,
    rolloff: 0.64,
    flatness: 0.2,
    attack: 0.26,
    sustain: 0.82,
    upperHarm: 0.74,
    oddBias: 0.52,
    vibrato: 0.64,
    reason: '柔缓弓弦起音、丰富高频泛音与明显揉弦，匹配独奏小提琴',
  },
  {
    id: 'viola',
    roles: ['melody', 'harmony'],
    midiRange: [48, 80],
    centroid: 0.4,
    rolloff: 0.48,
    flatness: 0.18,
    attack: 0.26,
    sustain: 0.8,
    upperHarm: 0.64,
    oddBias: 0.52,
    vibrato: 0.54,
    reason: '醇厚中音擦弦共鸣与连贯揉弦，匹配独奏中提琴',
  },
  {
    id: 'cello',
    roles: ['melody', 'bass'],
    midiRange: [36, 68],
    centroid: 0.28,
    rolloff: 0.34,
    flatness: 0.16,
    attack: 0.24,
    sustain: 0.82,
    upperHarm: 0.58,
    oddBias: 0.52,
    vibrato: 0.48,
    reason: '低音区浑厚连贯弓弦特征，匹配独奏大提琴',
  },
  {
    id: 'contrabass',
    roles: ['bass'],
    midiRange: [24, 56],
    centroid: 0.16,
    rolloff: 0.18,
    flatness: 0.18,
    attack: 0.2,
    sustain: 0.84,
    upperHarm: 0.42,
    oddBias: 0.54,
    vibrato: 0.24,
    reason: '深沉厚重弓弦摩擦琴箱低频底座，匹配交响低音提琴',
  },
  {
    id: 'string_ensemble',
    roles: ['harmony'],
    midiRange: [40, 92],
    centroid: 0.48,
    rolloff: 0.56,
    flatness: 0.22,
    attack: 0.18,
    sustain: 0.88,
    upperHarm: 0.72,
    oddBias: 0.52,
    vibrato: 0.36,
    reason: '宽广绵密的持续弦乐和声织体，匹配交响弦乐群',
  },
  {
    id: 'chamber_strings',
    roles: ['harmony', 'melody'],
    midiRange: [42, 90],
    centroid: 0.46,
    rolloff: 0.54,
    flatness: 0.18,
    attack: 0.3,
    sustain: 0.82,
    upperHarm: 0.68,
    oddBias: 0.52,
    vibrato: 0.44,
    reason: '通透精致的小编制弦乐四重奏质感，匹配室内乐弦乐四重奏',
  },
  {
    id: 'staccato_strings',
    roles: ['harmony', 'melody'],
    midiRange: [42, 90],
    centroid: 0.54,
    rolloff: 0.62,
    flatness: 0.26,
    attack: 0.88,
    sustain: 0.22,
    upperHarm: 0.7,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '短促锐利松香咬弦脉冲，匹配顿弓断奏弦乐',
  },
  {
    id: 'pizzicato_strings',
    roles: ['harmony', 'melody'],
    midiRange: [40, 86],
    centroid: 0.28,
    rolloff: 0.32,
    flatness: 0.2,
    attack: 0.84,
    sustain: 0.18,
    upperHarm: 0.42,
    oddBias: 0.52,
    vibrato: 0.04,
    reason: '轻盈短促木质弹性弦乐拨奏，匹配拨奏弦乐群',
  },
  {
    id: 'soft_string_pad',
    roles: ['harmony'],
    midiRange: [32, 86],
    centroid: 0.26,
    rolloff: 0.3,
    flatness: 0.18,
    attack: 0.1,
    sustain: 0.94,
    upperHarm: 0.44,
    oddBias: 0.52,
    vibrato: 0.22,
    reason: '弱音器压暗的缓慢绵密持续弦乐，匹配柔弦铺底',
  },

  // ===== Winds & Brass (21) =====
  {
    id: 'flute',
    roles: ['melody'],
    midiRange: [60, 96],
    centroid: 0.36,
    rolloff: 0.34,
    flatness: 0.3,
    attack: 0.32,
    sustain: 0.76,
    upperHarm: 0.24,
    oddBias: 0.56,
    vibrato: 0.42,
    reason: '高音区纯净基频与轻柔气声，匹配交响长笛',
  },
  {
    id: 'piccolo',
    roles: ['melody'],
    midiRange: [74, 108],
    centroid: 0.64,
    rolloff: 0.68,
    flatness: 0.26,
    attack: 0.44,
    sustain: 0.74,
    upperHarm: 0.38,
    oddBias: 0.52,
    vibrato: 0.38,
    reason: '超高音区穿透力银亮笛音，匹配短笛',
  },
  {
    id: 'bass_flute',
    roles: ['melody', 'harmony'],
    midiRange: [42, 72],
    centroid: 0.18,
    rolloff: 0.2,
    flatness: 0.34,
    attack: 0.24,
    sustain: 0.78,
    upperHarm: 0.22,
    oddBias: 0.58,
    vibrato: 0.3,
    reason: '中低音区厚实气声暖木管质感，匹配低音长笛',
  },
  {
    id: 'pan_flute',
    roles: ['melody'],
    midiRange: [57, 92],
    centroid: 0.4,
    rolloff: 0.42,
    flatness: 0.48,
    attack: 0.28,
    sustain: 0.72,
    upperHarm: 0.28,
    oddBias: 0.64,
    vibrato: 0.36,
    reason: '飘逸明显气声与清透排管音色，匹配空灵排箫',
  },
  {
    id: 'ocarina',
    roles: ['melody'],
    midiRange: [60, 90],
    centroid: 0.26,
    rolloff: 0.22,
    flatness: 0.12,
    attack: 0.34,
    sustain: 0.76,
    upperHarm: 0.12,
    oddBias: 0.6,
    vibrato: 0.28,
    reason: '近乎纯正弦的圆润空心腔体音色，匹配治愈陶笛',
  },
  {
    id: 'irish_whistle',
    roles: ['melody'],
    midiRange: [62, 96],
    centroid: 0.46,
    rolloff: 0.48,
    flatness: 0.34,
    attack: 0.46,
    sustain: 0.74,
    upperHarm: 0.32,
    oddBias: 0.54,
    vibrato: 0.46,
    reason: '清甜气声与凯尔特快速倚音滑指，匹配爱尔兰锡哨',
  },
  {
    id: 'clarinet',
    roles: ['melody'],
    midiRange: [50, 88],
    centroid: 0.34,
    rolloff: 0.4,
    flatness: 0.16,
    attack: 0.38,
    sustain: 0.78,
    upperHarm: 0.54,
    oddBias: 0.84,
    vibrato: 0.24,
    reason: '奇次谐波显著占优的圆润木管特征，匹配单簧管',
  },
  {
    id: 'oboe',
    roles: ['melody'],
    midiRange: [58, 88],
    centroid: 0.56,
    rolloff: 0.6,
    flatness: 0.18,
    attack: 0.36,
    sustain: 0.8,
    upperHarm: 0.76,
    oddBias: 0.54,
    vibrato: 0.4,
    reason: '明亮集中中高频双簧共振峰，匹配双簧管',
  },
  {
    id: 'english_horn',
    roles: ['melody'],
    midiRange: [50, 80],
    centroid: 0.4,
    rolloff: 0.44,
    flatness: 0.18,
    attack: 0.34,
    sustain: 0.8,
    upperHarm: 0.66,
    oddBias: 0.54,
    vibrato: 0.4,
    reason: '苍凉深沉的中音双簧木管独白，匹配英国管',
  },
  {
    id: 'bassoon',
    roles: ['bass', 'melody'],
    midiRange: [34, 70],
    centroid: 0.24,
    rolloff: 0.28,
    flatness: 0.18,
    attack: 0.38,
    sustain: 0.78,
    upperHarm: 0.54,
    oddBias: 0.56,
    vibrato: 0.22,
    reason: '木质双簧颗粒感与厚重低音木管共鸣，匹配巴松管',
  },
  {
    id: 'soprano_sax',
    roles: ['melody'],
    midiRange: [56, 88],
    centroid: 0.54,
    rolloff: 0.58,
    flatness: 0.22,
    attack: 0.4,
    sustain: 0.78,
    upperHarm: 0.72,
    oddBias: 0.52,
    vibrato: 0.58,
    reason: '清亮甜润的高音单簧管状萨克斯共鸣，匹配高音萨克斯',
  },
  {
    id: 'alto_sax',
    roles: ['melody'],
    midiRange: [50, 82],
    centroid: 0.46,
    rolloff: 0.52,
    flatness: 0.26,
    attack: 0.38,
    sustain: 0.78,
    upperHarm: 0.68,
    oddBias: 0.54,
    vibrato: 0.58,
    reason: '温暖簧片中高频共振与爵士揉弦，匹配爵士中音萨克斯',
  },
  {
    id: 'tenor_sax',
    roles: ['melody'],
    midiRange: [44, 76],
    centroid: 0.34,
    rolloff: 0.4,
    flatness: 0.3,
    attack: 0.36,
    sustain: 0.78,
    upperHarm: 0.62,
    oddBias: 0.54,
    vibrato: 0.56,
    reason: '低沉磁性气声与醇厚簧片延音，匹配次中音萨克斯',
  },
  {
    id: 'harmonica',
    roles: ['melody'],
    midiRange: [55, 88],
    centroid: 0.62,
    rolloff: 0.66,
    flatness: 0.26,
    attack: 0.46,
    sustain: 0.78,
    upperHarm: 0.78,
    oddBias: 0.56,
    vibrato: 0.56,
    reason: '清亮自由簧共振与气息弯音，匹配布鲁斯口琴',
  },
  {
    id: 'trumpet',
    roles: ['melody'],
    midiRange: [54, 86],
    centroid: 0.66,
    rolloff: 0.72,
    flatness: 0.2,
    attack: 0.52,
    sustain: 0.82,
    upperHarm: 0.82,
    oddBias: 0.52,
    vibrato: 0.36,
    reason: '辉煌铜管高次谐波张力，匹配交响小号',
  },
  {
    id: 'muted_trumpet',
    roles: ['melody'],
    midiRange: [54, 84],
    centroid: 0.74,
    rolloff: 0.72,
    flatness: 0.28,
    attack: 0.54,
    sustain: 0.76,
    upperHarm: 0.78,
    oddBias: 0.58,
    vibrato: 0.34,
    reason: '金属弱音器高频鼻音共鸣与私密爵士味，匹配弱音器爵士小号',
  },
  {
    id: 'french_horn',
    roles: ['melody', 'harmony'],
    midiRange: [42, 74],
    centroid: 0.28,
    rolloff: 0.32,
    flatness: 0.16,
    attack: 0.34,
    sustain: 0.84,
    upperHarm: 0.52,
    oddBias: 0.52,
    vibrato: 0.2,
    reason: '宏厚温暖中低音铜管共鸣，匹配交响圆号',
  },
  {
    id: 'trombone',
    roles: ['melody', 'harmony', 'bass'],
    midiRange: [40, 72],
    centroid: 0.34,
    rolloff: 0.4,
    flatness: 0.2,
    attack: 0.44,
    sustain: 0.82,
    upperHarm: 0.62,
    oddBias: 0.52,
    vibrato: 0.24,
    reason: '宽广饱满拉管铜管质感，匹配交响长号',
  },
  {
    id: 'tuba',
    roles: ['bass'],
    midiRange: [28, 54],
    centroid: 0.18,
    rolloff: 0.22,
    flatness: 0.16,
    attack: 0.34,
    sustain: 0.8,
    upperHarm: 0.46,
    oddBias: 0.52,
    vibrato: 0.12,
    reason: '宏厚铜管低音地基特征，匹配交响大号',
  },
  {
    id: 'brass_section',
    roles: ['harmony'],
    midiRange: [42, 84],
    centroid: 0.6,
    rolloff: 0.68,
    flatness: 0.24,
    attack: 0.54,
    sustain: 0.84,
    upperHarm: 0.82,
    oddBias: 0.52,
    vibrato: 0.24,
    reason: '宽厚强劲铜管和声齐奏感，匹配交响铜管合奏',
  },
  {
    id: 'bagpipes',
    roles: ['melody'],
    midiRange: [56, 78],
    centroid: 0.68,
    rolloff: 0.72,
    flatness: 0.22,
    attack: 0.62,
    sustain: 0.98,
    upperHarm: 0.86,
    oddBias: 0.54,
    vibrato: 0.04,
    nichePenalty: 0.2,
    reason: '无停顿连续双簧旋律管与持续低音共鸣，匹配苏格兰风笛',
  },

  // ===== Mallets, Bells & Idiophones (16) =====
  {
    id: 'marimba',
    roles: ['melody', 'harmony'],
    midiRange: [45, 88],
    centroid: 0.24,
    rolloff: 0.26,
    flatness: 0.14,
    attack: 0.88,
    sustain: 0.22,
    upperHarm: 0.26,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '短促圆润木质敲击泛音，匹配马林巴木琴',
  },
  {
    id: 'xylophone',
    roles: ['melody'],
    midiRange: [62, 102],
    centroid: 0.56,
    rolloff: 0.6,
    flatness: 0.18,
    attack: 0.94,
    sustain: 0.14,
    upperHarm: 0.44,
    oddBias: 0.58,
    vibrato: 0.04,
    reason: '硬槌高亮短促木片颗粒感，匹配明亮木琴',
  },
  {
    id: 'vibraphone',
    roles: ['melody', 'harmony'],
    midiRange: [53, 88],
    centroid: 0.3,
    rolloff: 0.32,
    flatness: 0.1,
    attack: 0.8,
    sustain: 0.6,
    upperHarm: 0.28,
    oddBias: 0.52,
    vibrato: 0.22,
    reason: '清透金属长延音与柔缓颤音，匹配颤音琴',
  },
  {
    id: 'celesta',
    roles: ['melody', 'harmony'],
    midiRange: [60, 100],
    centroid: 0.44,
    rolloff: 0.44,
    flatness: 0.08,
    attack: 0.82,
    sustain: 0.52,
    upperHarm: 0.32,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '高音区晶莹梦幻钢片泛音，匹配交响钢片琴',
  },
  {
    id: 'glockenspiel',
    roles: ['melody'],
    midiRange: [72, 108],
    centroid: 0.68,
    rolloff: 0.72,
    flatness: 0.08,
    attack: 0.92,
    sustain: 0.56,
    upperHarm: 0.42,
    oddBias: 0.52,
    vibrato: 0.04,
    reason: '极高音区璀璨星辰钢片铃音，匹配交响钟琴',
  },
  {
    id: 'music_box',
    roles: ['melody', 'harmony'],
    midiRange: [60, 98],
    centroid: 0.52,
    rolloff: 0.54,
    flatness: 0.08,
    attack: 0.9,
    sustain: 0.42,
    upperHarm: 0.34,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '晶莹纯净音梳拨片余韵，匹配八音盒',
  },
  {
    id: 'tubular_bells',
    roles: ['melody', 'harmony'],
    midiRange: [54, 84],
    centroid: 0.44,
    rolloff: 0.5,
    flatness: 0.16,
    attack: 0.86,
    sustain: 0.76,
    upperHarm: 0.58,
    oddBias: 0.5,
    vibrato: 0.08,
    nichePenalty: 0.1,
    reason: '庄严悠长金属圆管非谐共振，匹配教堂管钟',
  },
  {
    id: 'timpani',
    roles: ['bass'],
    midiRange: [34, 58],
    centroid: 0.14,
    rolloff: 0.16,
    flatness: 0.24,
    attack: 0.82,
    sustain: 0.42,
    upperHarm: 0.32,
    oddBias: 0.52,
    vibrato: 0.06,
    nichePenalty: 0.12,
    reason: '低音定音鼓重槌下潜冲击与铜釜余韵，匹配交响定音鼓',
  },
  {
    id: 'kalimba',
    roles: ['melody'],
    midiRange: [55, 88],
    centroid: 0.32,
    rolloff: 0.34,
    flatness: 0.12,
    attack: 0.86,
    sustain: 0.34,
    upperHarm: 0.28,
    oddBias: 0.58,
    vibrato: 0.04,
    reason: '轻盈纯净金属音片拨动瞬态，匹配卡林巴拇指琴',
  },
  {
    id: 'kalimba_soft',
    roles: ['melody', 'harmony'],
    midiRange: [50, 88],
    centroid: 0.24,
    rolloff: 0.26,
    flatness: 0.12,
    attack: 0.78,
    sustain: 0.38,
    upperHarm: 0.24,
    oddBias: 0.56,
    vibrato: 0.04,
    reason: '木质共鸣箱柔和甜润簧片拨奏，匹配拇指琴',
  },
  {
    id: 'handpan',
    roles: ['melody', 'harmony'],
    midiRange: [48, 82],
    centroid: 0.24,
    rolloff: 0.28,
    flatness: 0.12,
    attack: 0.74,
    sustain: 0.64,
    upperHarm: 0.36,
    oddBias: 0.46,
    vibrato: 0.12,
    reason: '钢壳基音叠加八度/十二度共鸣拍频，匹配空灵手碟',
  },
  {
    id: 'steel_drums',
    roles: ['melody', 'harmony'],
    midiRange: [55, 90],
    centroid: 0.46,
    rolloff: 0.5,
    flatness: 0.16,
    attack: 0.84,
    sustain: 0.46,
    upperHarm: 0.48,
    oddBias: 0.48,
    vibrato: 0.06,
    reason: '清亮加勒比钢桶共鸣泛音，匹配热带钢鼓',
  },
  {
    id: 'singing_bowl',
    roles: ['harmony', 'melody'],
    midiRange: [40, 80],
    centroid: 0.2,
    rolloff: 0.22,
    flatness: 0.06,
    attack: 0.24,
    sustain: 0.96,
    upperHarm: 0.24,
    oddBias: 0.5,
    vibrato: 0.22,
    nichePenalty: 0.22,
    reason: '极长非谐金属钵拍频共鸣，匹配喜马拉雅颂钵',
  },
  {
    id: 'waterphone',
    roles: ['melody', 'harmony'],
    midiRange: [44, 92],
    centroid: 0.52,
    rolloff: 0.6,
    flatness: 0.62,
    attack: 0.28,
    sustain: 0.88,
    upperHarm: 0.62,
    oddBias: 0.52,
    vibrato: 0.46,
    nichePenalty: 0.28,
    reason: '非谐金属齿摩擦与弯音氛围，匹配水琴',
  },
  {
    id: 'wind_chimes',
    roles: ['melody', 'harmony'],
    midiRange: [72, 106],
    centroid: 0.8,
    rolloff: 0.86,
    flatness: 0.14,
    attack: 0.9,
    sustain: 0.58,
    upperHarm: 0.46,
    oddBias: 0.5,
    vibrato: 0.1,
    nichePenalty: 0.24,
    reason: '超高音细碎金属管闪烁，匹配风铃',
  },
  {
    id: 'bowed_glass',
    roles: ['melody', 'harmony'],
    midiRange: [52, 96],
    centroid: 0.34,
    rolloff: 0.32,
    flatness: 0.14,
    attack: 0.14,
    sustain: 0.94,
    upperHarm: 0.14,
    oddBias: 0.5,
    vibrato: 0.18,
    nichePenalty: 0.14,
    reason: '极慢弓毛摩擦纯净正弦玻璃泛音，匹配弓弦玻璃琴',
  },

  // ===== Basses (11) =====
  {
    id: 'electric_bass',
    roles: ['bass'],
    midiRange: [28, 56],
    centroid: 0.22,
    rolloff: 0.26,
    flatness: 0.16,
    attack: 0.68,
    sustain: 0.56,
    upperHarm: 0.48,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '低频清晰弹性指弹颗粒，匹配指弹电贝斯',
  },
  {
    id: 'pick_bass',
    roles: ['bass'],
    midiRange: [28, 58],
    centroid: 0.36,
    rolloff: 0.42,
    flatness: 0.22,
    attack: 0.84,
    sustain: 0.52,
    upperHarm: 0.64,
    oddBias: 0.52,
    vibrato: 0.06,
    reason: '清脆硬拨片起音与紧实摇滚低频驱动，匹配拨片摇滚贝斯',
  },
  {
    id: 'fretless_bass',
    roles: ['bass'],
    midiRange: [28, 60],
    centroid: 0.24,
    rolloff: 0.26,
    flatness: 0.14,
    attack: 0.46,
    sustain: 0.66,
    upperHarm: 0.44,
    oddBias: 0.52,
    vibrato: 0.38,
    reason: '柔和滑音切入与吟唱中频共鸣，匹配无品滑音贝斯',
  },
  {
    id: 'slap_bass',
    roles: ['bass'],
    midiRange: [28, 58],
    centroid: 0.48,
    rolloff: 0.56,
    flatness: 0.28,
    attack: 0.92,
    sustain: 0.38,
    upperHarm: 0.72,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '低音区强劲脆响品丝击勾瞬态，匹配 Slap 击弦贝斯',
  },
  {
    id: 'upright_bass',
    roles: ['bass'],
    midiRange: [28, 56],
    centroid: 0.16,
    rolloff: 0.18,
    flatness: 0.18,
    attack: 0.64,
    sustain: 0.34,
    upperHarm: 0.32,
    oddBias: 0.54,
    vibrato: 0.1,
    reason: '温厚木质低频与自然衰减，匹配立式低音提琴',
  },
  {
    id: 'bass_808_glide',
    roles: ['bass'],
    midiRange: [24, 54],
    centroid: 0.12,
    rolloff: 0.15,
    flatness: 0.12,
    attack: 0.68,
    sustain: 0.78,
    upperHarm: 0.28,
    oddBias: 0.54,
    vibrato: 0.2,
    reason: '超低频下潜与滑音饱和重低音，匹配 808 滑音重低音',
  },
  {
    id: 'synth_sub_bass',
    roles: ['bass'],
    midiRange: [24, 54],
    centroid: 0.1,
    rolloff: 0.12,
    flatness: 0.08,
    attack: 0.52,
    sustain: 0.82,
    upperHarm: 0.2,
    oddBias: 0.58,
    vibrato: 0.04,
    reason: '极纯超低频长延音下潜，匹配次低音合成贝斯',
  },
  {
    id: 'synth_moog_bass',
    roles: ['bass'],
    midiRange: [24, 58],
    centroid: 0.32,
    rolloff: 0.38,
    flatness: 0.18,
    attack: 0.7,
    sustain: 0.74,
    upperHarm: 0.68,
    oddBias: 0.52,
    vibrato: 0.08,
    reason: '厚实三振荡器梯形低通模拟扫频，匹配 Moog 模拟贝斯',
  },
  {
    id: 'synth_reese_bass',
    roles: ['bass'],
    midiRange: [24, 54],
    centroid: 0.24,
    rolloff: 0.28,
    flatness: 0.22,
    attack: 0.36,
    sustain: 0.88,
    upperHarm: 0.64,
    oddBias: 0.5,
    vibrato: 0.26,
    reason: '厚重失谐滚动低通电子低音，匹配 Reese 暗黑贝斯',
  },
  {
    id: 'synth_acid_bass',
    roles: ['bass'],
    midiRange: [28, 60],
    centroid: 0.44,
    rolloff: 0.5,
    flatness: 0.24,
    attack: 0.76,
    sustain: 0.64,
    upperHarm: 0.76,
    oddBias: 0.5,
    vibrato: 0.12,
    reason: '高共振 TB-303 酸味低通扫频，匹配 Acid 303 贝斯',
  },
  {
    id: 'sub_drone',
    roles: ['bass'],
    midiRange: [21, 50],
    centroid: 0.06,
    rolloff: 0.08,
    flatness: 0.06,
    attack: 0.18,
    sustain: 0.94,
    upperHarm: 0.12,
    oddBias: 0.5,
    vibrato: 0.04,
    nichePenalty: 0.18,
    reason: '极缓纯净次低频持续承托，匹配次低频铺底',
  },
  // ===== Epic Chinese Symphonic & Cinematic Timbres (5 melodic) =====
  {
    id: 'jinghu',
    roles: ['melody'],
    midiRange: [62, 96],
    centroid: 0.78,
    rolloff: 0.84,
    flatness: 0.24,
    attack: 0.34,
    sustain: 0.78,
    upperHarm: 0.88,
    oddBias: 0.54,
    vibrato: 0.86,
    folkOnly: true,
    nichePenalty: 0.1,
    reason: '极高穿透竹筒蛇皮擦弦与浓烈戏曲哭腔揉弦，匹配戏曲京胡',
  },
  {
    id: 'war_horn',
    roles: ['melody', 'harmony', 'bass'],
    midiRange: [26, 60],
    centroid: 0.2,
    rolloff: 0.24,
    flatness: 0.24,
    attack: 0.14,
    sustain: 0.92,
    upperHarm: 0.42,
    oddBias: 0.52,
    vibrato: 0.12,
    nichePenalty: 0.14,
    reason: '深沉辽阔的低音号角与战场风啸泛音，匹配远古战角',
  },
  {
    id: 'cinematic_braam',
    roles: ['harmony', 'bass'],
    midiRange: [21, 56],
    centroid: 0.32,
    rolloff: 0.44,
    flatness: 0.38,
    attack: 0.62,
    sustain: 0.88,
    upperHarm: 0.76,
    oddBias: 0.52,
    vibrato: 0.06,
    nichePenalty: 0.14,
    reason: '排山倒海的低频铜管饱和咆哮与震胸亚低频冲击，匹配史诗铜管重击 Braam',
  },
  {
    id: 'epic_choir',
    roles: ['harmony'],
    midiRange: [38, 84],
    centroid: 0.44,
    rolloff: 0.5,
    flatness: 0.3,
    attack: 0.2,
    sustain: 0.92,
    upperHarm: 0.62,
    oddBias: 0.5,
    vibrato: 0.3,
    nichePenalty: 0.12,
    reason: '宏大厚重交响混声齐唱与宽广胸腔共振峰，匹配史诗战歌大合唱',
  },
  {
    id: 'hybrid_epic_bass',
    roles: ['bass'],
    midiRange: [24, 54],
    centroid: 0.34,
    rolloff: 0.42,
    flatness: 0.3,
    attack: 0.78,
    sustain: 0.74,
    upperHarm: 0.72,
    oddBias: 0.58,
    vibrato: 0.06,
    nichePenalty: 0.12,
    reason: '紧致饱和工业脉冲与锁定亚低频能量，匹配史诗工业重低音',
  },
  // ===== Modern Warfare Middle Eastern & Tactical Industrial Timbres (4 melodic) =====
  {
    id: 'kamancheh',
    roles: ['melody'],
    midiRange: [55, 96],
    centroid: 0.64,
    rolloff: 0.72,
    flatness: 0.24,
    attack: 0.3,
    sustain: 0.78,
    upperHarm: 0.76,
    oddBias: 0.52,
    vibrato: 0.8,
    nichePenalty: 0.12,
    reason: '沙哑幽怨的中东球形琴筒擦弦与微音滑奏，匹配中东卡曼查拉弦',
  },
  {
    id: 'mizmar',
    roles: ['melody'],
    midiRange: [57, 94],
    centroid: 0.7,
    rolloff: 0.78,
    flatness: 0.28,
    attack: 0.42,
    sustain: 0.82,
    upperHarm: 0.86,
    oddBias: 0.52,
    vibrato: 0.64,
    nichePenalty: 0.12,
    reason: '苍凉狂野的中东双簧管嘶鸣与浓烈气颤共振峰，匹配中东战地双簧管',
  },
  {
    id: 'electric_cello',
    roles: ['melody', 'harmony', 'bass'],
    midiRange: [33, 76],
    centroid: 0.42,
    rolloff: 0.54,
    flatness: 0.34,
    attack: 0.44,
    sustain: 0.8,
    upperHarm: 0.76,
    oddBias: 0.54,
    vibrato: 0.34,
    nichePenalty: 0.1,
    reason: '暗黑过载弓弦颗粒与浑厚大提琴低频，匹配侵略性失真电大提琴',
  },
  {
    id: 'tactical_pulse_synth',
    roles: ['harmony', 'bass'],
    midiRange: [26, 74],
    centroid: 0.46,
    rolloff: 0.54,
    flatness: 0.28,
    attack: 0.84,
    sustain: 0.48,
    upperHarm: 0.7,
    oddBias: 0.62,
    vibrato: 0.04,
    nichePenalty: 0.12,
    reason: '冷峻紧绷的高共振电子脉冲包络，匹配战术工业脉冲合成器',
  },

  // ===== Chinese Folk (boosted when pentatonicRatio is high) (14) =====
  {
    id: 'guzheng',
    roles: ['melody', 'harmony'],
    midiRange: [42, 90],
    centroid: 0.5,
    rolloff: 0.56,
    flatness: 0.18,
    attack: 0.84,
    sustain: 0.46,
    upperHarm: 0.64,
    oddBias: 0.5,
    vibrato: 0.18,
    folkOnly: true,
    reason: '五声音阶清脆拨弦与金石余韵，匹配古筝',
  },
  {
    id: 'guqin',
    roles: ['melody', 'harmony'],
    midiRange: [41, 78],
    centroid: 0.26,
    rolloff: 0.3,
    flatness: 0.14,
    attack: 0.58,
    sustain: 0.52,
    upperHarm: 0.42,
    oddBias: 0.52,
    vibrato: 0.26,
    folkOnly: true,
    reason: '五声音阶中低音沉厚丝弦余韵，匹配古琴',
  },
  {
    id: 'pipa',
    roles: ['melody', 'harmony'],
    midiRange: [48, 86],
    centroid: 0.58,
    rolloff: 0.62,
    flatness: 0.24,
    attack: 0.92,
    sustain: 0.24,
    upperHarm: 0.68,
    oddBias: 0.52,
    vibrato: 0.1,
    folkOnly: true,
    reason: '五声音阶急促清脆弹挑颗粒感，匹配琵琶',
  },
  {
    id: 'zhongruan',
    roles: ['bass', 'harmony'],
    midiRange: [43, 72],
    centroid: 0.3,
    rolloff: 0.34,
    flatness: 0.16,
    attack: 0.72,
    sustain: 0.38,
    upperHarm: 0.46,
    oddBias: 0.52,
    vibrato: 0.08,
    folkOnly: true,
    reason: '五声音阶温润圆厚中低音弹拨，匹配中阮',
  },
  {
    id: 'yangqin',
    roles: ['melody', 'harmony'],
    midiRange: [48, 94],
    centroid: 0.64,
    rolloff: 0.7,
    flatness: 0.22,
    attack: 0.94,
    sustain: 0.42,
    upperHarm: 0.78,
    oddBias: 0.5,
    vibrato: 0.06,
    folkOnly: true,
    reason: '五声音阶竹槌击弦金属清脆颗粒，匹配扬琴',
  },
  {
    id: 'dizi',
    roles: ['melody'],
    midiRange: [62, 96],
    centroid: 0.58,
    rolloff: 0.64,
    flatness: 0.26,
    attack: 0.34,
    sustain: 0.78,
    upperHarm: 0.58,
    oddBias: 0.52,
    vibrato: 0.48,
    folkOnly: true,
    reason: '五声音阶高音明亮竹管与笛膜共鸣，匹配江南竹笛',
  },
  {
    id: 'xiao',
    roles: ['melody'],
    midiRange: [53, 84],
    centroid: 0.28,
    rolloff: 0.3,
    flatness: 0.42,
    attack: 0.24,
    sustain: 0.76,
    upperHarm: 0.28,
    oddBias: 0.68,
    vibrato: 0.42,
    folkOnly: true,
    reason: '五声音阶低润气声竹管吹奏，匹配古风洞箫',
  },
  {
    id: 'hulusi',
    roles: ['melody'],
    midiRange: [58, 84],
    centroid: 0.26,
    rolloff: 0.28,
    flatness: 0.14,
    attack: 0.34,
    sustain: 0.78,
    upperHarm: 0.32,
    oddBias: 0.78,
    vibrato: 0.52,
    folkOnly: true,
    reason: '甜润圆融葫芦腔体铜簧揉弦，匹配葫芦丝',
  },
  {
    id: 'bawu',
    roles: ['melody'],
    midiRange: [52, 78],
    centroid: 0.2,
    rolloff: 0.22,
    flatness: 0.14,
    attack: 0.36,
    sustain: 0.78,
    upperHarm: 0.28,
    oddBias: 0.8,
    vibrato: 0.4,
    folkOnly: true,
    reason: '温润低回横吹铜簧木管音色，匹配民乐巴乌',
  },
  {
    id: 'suona',
    roles: ['melody'],
    midiRange: [56, 92],
    centroid: 0.78,
    rolloff: 0.84,
    flatness: 0.26,
    attack: 0.54,
    sustain: 0.84,
    upperHarm: 0.9,
    oddBias: 0.52,
    vibrato: 0.6,
    folkOnly: true,
    reason: '高亢穿透双簧铜碗共鸣，匹配唢呐',
  },
  {
    id: 'sheng',
    roles: ['melody', 'harmony'],
    midiRange: [55, 90],
    centroid: 0.48,
    rolloff: 0.54,
    flatness: 0.14,
    attack: 0.48,
    sustain: 0.86,
    upperHarm: 0.64,
    oddBias: 0.54,
    vibrato: 0.16,
    folkOnly: true,
    reason: '清亮圆润东方自由簧管和声，匹配民乐笙',
  },
  {
    id: 'erhu',
    roles: ['melody'],
    midiRange: [58, 92],
    centroid: 0.54,
    rolloff: 0.6,
    flatness: 0.2,
    attack: 0.24,
    sustain: 0.82,
    upperHarm: 0.7,
    oddBias: 0.52,
    vibrato: 0.78,
    folkOnly: true,
    reason: '五声音阶婉转弓弦揉弦与鼻音共鸣，匹配二胡',
  },
  {
    id: 'matouqin',
    roles: ['melody', 'bass'],
    midiRange: [43, 78],
    centroid: 0.32,
    rolloff: 0.36,
    flatness: 0.22,
    attack: 0.2,
    sustain: 0.84,
    upperHarm: 0.54,
    oddBias: 0.54,
    vibrato: 0.74,
    folkOnly: true,
    reason: '草原宽幅深沉揉弦弓弦共鸣，匹配马头琴',
  },
  {
    id: 'bianzhong',
    roles: ['melody', 'harmony'],
    midiRange: [48, 88],
    centroid: 0.44,
    rolloff: 0.48,
    flatness: 0.14,
    attack: 0.86,
    sustain: 0.74,
    upperHarm: 0.56,
    oddBias: 0.5,
    vibrato: 0.08,
    folkOnly: true,
    reason: '青铜钟体非谐拍频古雅余韵，匹配曾侯乙编钟',
  },

  // ===== World & Traditional Plucked/Winds (8) =====
  {
    id: 'koto',
    roles: ['melody', 'harmony'],
    midiRange: [44, 88],
    centroid: 0.52,
    rolloff: 0.58,
    flatness: 0.18,
    attack: 0.86,
    sustain: 0.48,
    upperHarm: 0.64,
    oddBias: 0.5,
    vibrato: 0.24,
    nichePenalty: 0.08,
    reason: '泡桐共鸣箱清朗拨弦与押手滑音，匹配日本十三弦筝',
  },
  {
    id: 'shamisen',
    roles: ['melody', 'harmony'],
    midiRange: [46, 82],
    centroid: 0.64,
    rolloff: 0.68,
    flatness: 0.28,
    attack: 0.94,
    sustain: 0.22,
    upperHarm: 0.74,
    oddBias: 0.54,
    vibrato: 0.12,
    nichePenalty: 0.1,
    reason: '干脆拨子击皮爆发力与三味弦嗡鸣，匹配三味线',
  },
  {
    id: 'oud',
    roles: ['melody', 'harmony'],
    midiRange: [40, 78],
    centroid: 0.34,
    rolloff: 0.38,
    flatness: 0.18,
    attack: 0.68,
    sustain: 0.38,
    upperHarm: 0.48,
    oddBias: 0.52,
    vibrato: 0.22,
    nichePenalty: 0.08,
    reason: '无品深沉梨木大腹琴箱弹拨，匹配中东乌德琴',
  },
  {
    id: 'sitar',
    roles: ['melody'],
    midiRange: [48, 84],
    centroid: 0.62,
    rolloff: 0.68,
    flatness: 0.26,
    attack: 0.84,
    sustain: 0.58,
    upperHarm: 0.82,
    oddBias: 0.52,
    vibrato: 0.42,
    nichePenalty: 0.12,
    reason: '金属琴码嗡鸣泛音与拉弦滑音，匹配印度西塔琴',
  },
  {
    id: 'duduk',
    roles: ['melody'],
    midiRange: [42, 72],
    centroid: 0.36,
    rolloff: 0.4,
    flatness: 0.28,
    attack: 0.26,
    sustain: 0.84,
    upperHarm: 0.64,
    oddBias: 0.54,
    vibrato: 0.48,
    nichePenalty: 0.1,
    reason: '沙哑鼻音双簧叹息感，匹配嘟嘟克笛',
  },
  {
    id: 'bansuri',
    roles: ['melody'],
    midiRange: [50, 84],
    centroid: 0.3,
    rolloff: 0.32,
    flatness: 0.38,
    attack: 0.26,
    sustain: 0.78,
    upperHarm: 0.24,
    oddBias: 0.6,
    vibrato: 0.38,
    nichePenalty: 0.08,
    reason: '柔美竹笛气声与滑音装饰，匹配印度班苏里笛',
  },
  {
    id: 'shakuhachi',
    roles: ['melody'],
    midiRange: [55, 86],
    centroid: 0.38,
    rolloff: 0.44,
    flatness: 0.52,
    attack: 0.32,
    sustain: 0.76,
    upperHarm: 0.34,
    oddBias: 0.64,
    vibrato: 0.44,
    nichePenalty: 0.08,
    reason: '强烈气冲起音与苍劲竹管滑奏，匹配禅意尺八',
  },
  {
    id: 'hammered_dulcimer',
    roles: ['melody', 'harmony'],
    midiRange: [42, 90],
    centroid: 0.54,
    rolloff: 0.6,
    flatness: 0.18,
    attack: 0.88,
    sustain: 0.48,
    upperHarm: 0.68,
    oddBias: 0.5,
    vibrato: 0.08,
    reason: '双弦落槌击弦清晰颗粒与余韵，匹配击弦大扬琴',
  },

  // ===== Electronic & Synths (16) =====
  {
    id: 'synth_lead',
    roles: ['melody'],
    midiRange: [42, 92],
    centroid: 0.6,
    rolloff: 0.68,
    flatness: 0.18,
    attack: 0.62,
    sustain: 0.84,
    upperHarm: 0.78,
    oddBias: 0.52,
    vibrato: 0.12,
    reason: '清晰稳定高频电子锯齿特征，匹配模拟合成主音',
  },
  {
    id: 'synth_supersaw',
    roles: ['melody', 'harmony'],
    midiRange: [42, 92],
    centroid: 0.7,
    rolloff: 0.78,
    flatness: 0.3,
    attack: 0.64,
    sustain: 0.86,
    upperHarm: 0.88,
    oddBias: 0.5,
    vibrato: 0.16,
    reason: '宽厚明亮多层失谐电子和弦/主音，匹配超级锯齿主音',
  },
  {
    id: 'future_bass_chord',
    roles: ['harmony', 'melody'],
    midiRange: [40, 90],
    centroid: 0.66,
    rolloff: 0.74,
    flatness: 0.34,
    attack: 0.46,
    sustain: 0.84,
    upperHarm: 0.86,
    oddBias: 0.5,
    vibrato: 0.24,
    reason: '七层超宽锯齿与泵感滤波律动，匹配 Future Bass 律动和弦',
  },
  {
    id: 'synth_pluck',
    roles: ['melody', 'harmony'],
    midiRange: [46, 92],
    centroid: 0.56,
    rolloff: 0.62,
    flatness: 0.18,
    attack: 0.9,
    sustain: 0.26,
    upperHarm: 0.66,
    oddBias: 0.5,
    vibrato: 0.06,
    reason: '极速滤波收束的电子颗粒拨奏，匹配未来拨弦合成',
  },
  {
    id: 'synth_arp_bell',
    roles: ['melody', 'harmony'],
    midiRange: [52, 96],
    centroid: 0.6,
    rolloff: 0.64,
    flatness: 0.14,
    attack: 0.9,
    sustain: 0.38,
    upperHarm: 0.54,
    oddBias: 0.5,
    vibrato: 0.04,
    reason: '利落脉冲调频钟铃颗粒与琶音质感，匹配合成琶音铃音',
  },
  {
    id: 'synth_fm_bell',
    roles: ['melody', 'harmony'],
    midiRange: [50, 96],
    centroid: 0.56,
    rolloff: 0.6,
    flatness: 0.1,
    attack: 0.86,
    sustain: 0.62,
    upperHarm: 0.52,
    oddBias: 0.48,
    vibrato: 0.06,
    reason: '经典双算子调频水晶钟声长尾，匹配 FM 水晶钟琴',
  },
  {
    id: 'phonk_cowbell',
    roles: ['melody'],
    midiRange: [52, 88],
    centroid: 0.58,
    rolloff: 0.6,
    flatness: 0.26,
    attack: 0.92,
    sustain: 0.24,
    upperHarm: 0.72,
    oddBias: 0.78,
    vibrato: 0.04,
    nichePenalty: 0.16,
    reason: '饱和双音金属方波牛铃，匹配 Phonk 旋律牛铃',
  },
  {
    id: 'synth_brass',
    roles: ['melody', 'harmony'],
    midiRange: [42, 86],
    centroid: 0.58,
    rolloff: 0.64,
    flatness: 0.2,
    attack: 0.56,
    sustain: 0.84,
    upperHarm: 0.76,
    oddBias: 0.5,
    vibrato: 0.14,
    reason: '80s 模拟滤波铜管线条，匹配复古合成铜管',
  },
  {
    id: 'synth_pad',
    roles: ['harmony'],
    midiRange: [38, 88],
    centroid: 0.38,
    rolloff: 0.44,
    flatness: 0.2,
    attack: 0.16,
    sustain: 0.94,
    upperHarm: 0.56,
    oddBias: 0.52,
    vibrato: 0.14,
    reason: '柔缓长延音宽立体声铺底特征，匹配氛围合成铺底',
  },
  {
    id: 'synth_warm_pad',
    roles: ['harmony'],
    midiRange: [36, 90],
    centroid: 0.24,
    rolloff: 0.28,
    flatness: 0.16,
    attack: 0.12,
    sustain: 0.94,
    upperHarm: 0.34,
    oddBias: 0.54,
    vibrato: 0.12,
    reason: '慢起音温暖低通三角波簇，匹配暖光铺底',
  },
  {
    id: 'glass_pad',
    roles: ['harmony'],
    midiRange: [50, 96],
    centroid: 0.44,
    rolloff: 0.46,
    flatness: 0.12,
    attack: 0.14,
    sustain: 0.92,
    upperHarm: 0.36,
    oddBias: 0.48,
    vibrato: 0.1,
    reason: '晶莹微闪的高频玻璃铺底，匹配梦境玻璃铺底',
  },
  {
    id: 'analog_string_machine',
    roles: ['harmony'],
    midiRange: [36, 86],
    centroid: 0.44,
    rolloff: 0.52,
    flatness: 0.24,
    attack: 0.2,
    sustain: 0.92,
    upperHarm: 0.68,
    oddBias: 0.5,
    vibrato: 0.2,
    reason: 'Solina 三段分频复古合唱弦乐机，匹配模拟弦乐机',
  },
  {
    id: 'ambient_drone',
    roles: ['harmony', 'bass'],
    midiRange: [28, 72],
    centroid: 0.16,
    rolloff: 0.18,
    flatness: 0.2,
    attack: 0.08,
    sustain: 0.98,
    upperHarm: 0.3,
    oddBias: 0.52,
    vibrato: 0.18,
    nichePenalty: 0.18,
    reason: '极缓起音呼吸式氛围音墙，匹配氛围持续长音',
  },
  {
    id: 'dark_pad',
    roles: ['harmony'],
    midiRange: [28, 76],
    centroid: 0.14,
    rolloff: 0.16,
    flatness: 0.26,
    attack: 0.12,
    sustain: 0.94,
    upperHarm: 0.26,
    oddBias: 0.52,
    vibrato: 0.14,
    nichePenalty: 0.16,
    reason: '低频厚重、高频压暗的悬疑氛围铺底，匹配暗色铺底',
  },
  {
    id: 'chiptune_lead',
    roles: ['melody'],
    midiRange: [48, 96],
    centroid: 0.66,
    rolloff: 0.72,
    flatness: 0.08,
    attack: 0.9,
    sustain: 0.88,
    upperHarm: 0.72,
    oddBias: 0.88,
    vibrato: 0.08,
    reason: '极锐矩形脉冲波奇次谐波特征，匹配 8-Bit 复古芯片',
  },
  {
    id: 'chiptune_square',
    roles: ['melody', 'bass'],
    midiRange: [38, 96],
    centroid: 0.6,
    rolloff: 0.66,
    flatness: 0.08,
    attack: 0.94,
    sustain: 0.86,
    upperHarm: 0.68,
    oddBias: 0.94,
    vibrato: 0.06,
    reason: '纯正 50% 占空比奇次谐波，匹配 GameBoy 50% 方波',
  },
];

export const MATCHABLE_MELODIC_IDS: InstrumentId[] = PROTOTYPES.map((p) => p.id);

const CORE_PIANO_FAMILY = new Set<InstrumentId>(['grand_piano', 'felt_piano', 'electric_piano']);
const ALL_PIANO_FAMILY = new Set<InstrumentId>([
  'grand_piano',
  'bright_pop_piano',
  'upright_piano',
  'honky_tonk_piano',
  'felt_piano',
  'tape_piano',
  'electric_piano',
  'wurlitzer_ep',
  'dx7_ep',
  'lofi_keys',
  'rhodes_pad',
]);
const ACOUSTIC_PIANO_BASS = new Set<InstrumentId>([
  'grand_piano',
  'felt_piano',
  'bright_pop_piano',
  'upright_piano',
]);
const WIND_BRASS_MONO = new Set<InstrumentId>([
  'french_horn',
  'trumpet',
  'muted_trumpet',
  'trombone',
  'tuba',
  'flute',
  'piccolo',
  'bass_flute',
  'pan_flute',
  'ocarina',
  'irish_whistle',
  'clarinet',
  'oboe',
  'english_horn',
  'bassoon',
  'soprano_sax',
  'alto_sax',
  'tenor_sax',
  'harmonica',
  'bagpipes',
  'duduk',
  'bansuri',
  'shakuhachi',
  'hulusi',
  'bawu',
  'suona',
  'sheng',
  'dizi',
  'xiao',
]);

interface StyleRule {
  leads: Set<InstrumentId>;
  harmonyBonus: Set<InstrumentId>;
  bassBonus: Set<InstrumentId>;
}

const STYLE_RULES: StyleRule[] = [
  {
    // Pop Vocals
    leads: new Set(['lead_vocal_soprano', 'lead_vocal_tenor', 'pop_female_vocal', 'pop_male_vocal', 'vocal_alto_hum']),
    harmonyBonus: new Set([
      'grand_piano',
      'bright_pop_piano',
      'felt_piano',
      'electric_piano',
      'dx7_ep',
      'acoustic_guitar',
      'fingerstyle_guitar',
      'chorus_electric_guitar',
      'soft_string_pad',
      'synth_warm_pad',
      'choir_aah',
    ]),
    bassBonus: new Set(['electric_bass', 'fretless_bass', 'synth_sub_bass', 'upright_bass']),
  },
  {
    // Acoustic / Folk Singer-Songwriter
    leads: new Set(['acoustic_guitar', 'fingerstyle_guitar', 'nylon_guitar', 'twelve_string_guitar', 'ukulele', 'banjo', 'mandolin', 'irish_whistle']),
    harmonyBonus: new Set(['acoustic_guitar', 'fingerstyle_guitar', 'twelve_string_guitar', 'nylon_guitar', 'autoharp', 'upright_piano', 'felt_piano', 'harmonica']),
    bassBonus: new Set(['upright_bass', 'electric_bass', 'fretless_bass']),
  },
  {
    // Rock & Metal
    leads: new Set(['electric_guitar', 'chorus_electric_guitar', 'crunch_guitar', 'overdrive_guitar', 'metal_guitar', 'muted_guitar']),
    harmonyBonus: new Set(['crunch_guitar', 'overdrive_guitar', 'muted_guitar', 'electric_guitar', 'chorus_electric_guitar', 'hammond_organ', 'synth_brass']),
    bassBonus: new Set(['pick_bass', 'electric_bass', 'slap_bass']),
  },
  {
    // EDM / Future Bass / Phonk / Synthwave / Chiptune
    leads: new Set(['synth_lead', 'synth_supersaw', 'future_bass_chord', 'synth_pluck', 'synth_arp_bell', 'synth_brass', 'vocal_chop_lead', 'phonk_cowbell', 'chiptune_lead', 'chiptune_square']),
    harmonyBonus: new Set(['future_bass_chord', 'synth_supersaw', 'synth_pad', 'synth_warm_pad', 'synth_arp_bell', 'analog_string_machine', 'glass_pad', 'synth_brass']),
    bassBonus: new Set(['synth_sub_bass', 'bass_808_glide', 'synth_moog_bass', 'synth_reese_bass', 'synth_acid_bass']),
  },
  {
    // Orchestral & Chamber
    leads: new Set(['violin', 'viola', 'cello', 'chamber_strings', 'string_ensemble', 'staccato_strings', 'flute', 'piccolo', 'oboe', 'english_horn', 'clarinet', 'bassoon', 'trumpet', 'french_horn', 'trombone', 'harp', 'celesta', 'glockenspiel']),
    harmonyBonus: new Set(['string_ensemble', 'chamber_strings', 'soft_string_pad', 'staccato_strings', 'harp', 'french_horn', 'brass_section', 'felt_piano']),
    bassBonus: new Set(['cello', 'contrabass', 'bassoon', 'tuba', 'timpani']),
  },
  {
    // Jazz, Tango & Lo-Fi
    leads: new Set(['alto_sax', 'tenor_sax', 'soprano_sax', 'muted_trumpet', 'jazz_guitar', 'vibraphone', 'lofi_keys', 'tape_piano', 'rhodes_pad', 'bandoneon', 'accordion']),
    harmonyBonus: new Set(['electric_piano', 'wurlitzer_ep', 'rhodes_pad', 'lofi_keys', 'jazz_guitar', 'vibraphone', 'bandoneon', 'accordion']),
    bassBonus: new Set(['upright_bass', 'fretless_bass', 'electric_bass']),
  },
  {
    // Chinese Folk & World
    leads: new Set(['guzheng', 'guqin', 'pipa', 'zhongruan', 'yangqin', 'dizi', 'xiao', 'hulusi', 'bawu', 'suona', 'sheng', 'erhu', 'matouqin', 'koto', 'shamisen', 'oud', 'sitar', 'duduk', 'bansuri', 'shakuhachi', 'hammered_dulcimer']),
    harmonyBonus: new Set(['guzheng', 'yangqin', 'hammered_dulcimer', 'pipa', 'zhongruan', 'sheng', 'guqin', 'koto', 'oud', 'harp']),
    bassBonus: new Set(['zhongruan', 'cello', 'matouqin', 'guqin', 'upright_bass']),
  },
];

export function computeTrackTimbreProfile(
  notes: NoteTimbreMetrics[],
  key: KeySignature,
  percussiveRatio: number
): TrackTimbreProfile {
  if (notes.length === 0) {
    return {
      avgMidi: 60,
      minMidi: 60,
      maxMidi: 60,
      avgCentroidHz: 1300,
      avgRolloffHz: 2600,
      avgFlatness: 0.06,
      avgAttack: 0.6,
      avgSustain: 0.45,
      avgOddRatio: 0.52,
      avgUpperHarmRatio: 0.5,
      avgVibratoCents: 4,
      avgDurSec: 0.4,
      pentatonicRatio: 0,
      percussiveRatio,
      polyphonyDensity: 1,
      noteCount: 0,
    };
  }

  let midiSum = 0;
  let minMidi = 127;
  let maxMidi = 0;
  let centSum = 0;
  let rollSum = 0;
  let flatSum = 0;
  let attSum = 0;
  let susSum = 0;
  let oddSum = 0;
  let upSum = 0;
  let vibSum = 0;
  let durSum = 0;
  let pentHits = 0;

  const majorTonic = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  const pentatonicSet = new Set([0, 2, 4, 7, 9]);

  // Estimate simultaneous chord density
  let overlapSum = 0;
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    midiSum += n.midi;
    if (n.midi < minMidi) minMidi = n.midi;
    if (n.midi > maxMidi) maxMidi = n.midi;
    centSum += n.avgCentroidHz;
    rollSum += n.rolloffHz ?? n.avgCentroidHz * 1.95;
    flatSum += n.flatness ?? 0.07;
    attSum += n.attackSharpness;
    susSum += n.sustainRatio ?? 0.45;
    oddSum += n.oddRatio ?? 0.52;
    upSum += n.upperHarmRatio ?? 0.5;
    vibSum += n.vibratoCents ?? 4;
    durSum += n.durationSec;

    const rel = (((Math.round(n.midi) - majorTonic) % 12) + 12) % 12;
    if (pentatonicSet.has(rel)) pentHits++;

    let sim = 1;
    for (let j = Math.max(0, i - 6); j < Math.min(notes.length, i + 6); j++) {
      if (i !== j && Math.abs(notes[j].startSec - n.startSec) < 0.08) sim++;
    }
    overlapSum += sim;
  }

  const len = notes.length;
  return {
    avgMidi: midiSum / len,
    minMidi,
    maxMidi,
    avgCentroidHz: centSum / len,
    avgRolloffHz: rollSum / len,
    avgFlatness: flatSum / len,
    avgAttack: attSum / len,
    avgSustain: susSum / len,
    avgOddRatio: oddSum / len,
    avgUpperHarmRatio: upSum / len,
    avgVibratoCents: vibSum / len,
    avgDurSec: durSum / len,
    pentatonicRatio: pentHits / len,
    percussiveRatio,
    polyphonyDensity: overlapSum / len,
    noteCount: len,
  };
}

/**
 * Classifies a track's measured acoustic timbre profile against all 138 melodic instruments,
 * returning the best restoration instrument + human-readable explanation + top 3 alternatives.
 */
export function matchTrackInstrument(
  profile: TrackTimbreProfile,
  role: TrackRole,
  leadHint?: InstrumentId
): InstrumentMatchResult {
  if (profile.noteCount === 0) {
    const fallback: InstrumentId =
      role === 'bass' ? 'electric_bass' : role === 'harmony' ? 'electric_piano' : 'grand_piano';
    return {
      instrument: fallback,
      reason: '默认推荐音色',
      alternatives:
        role === 'bass'
          ? ['upright_bass', 'synth_sub_bass', 'cello']
          : ['felt_piano', 'electric_piano', 'acoustic_guitar'],
    };
  }

  const isPentatonicFolk = profile.pentatonicRatio >= 0.87 && profile.noteCount >= 8;
  const pitchSpan = Math.max(0, profile.maxMidi - profile.minMidi);
  const isWidePolyKeyboardLike =
    profile.avgVibratoCents <= 10 &&
    profile.percussiveRatio >= 0.18 &&
    (profile.polyphonyDensity >= 1.65 || pitchSpan >= 34);
  const leadIsPiano = leadHint ? ALL_PIANO_FAMILY.has(leadHint) : false;
  const folkLeadSet = new Set<InstrumentId>([
    'guzheng',
    'guqin',
    'pipa',
    'zhongruan',
    'yangqin',
    'dizi',
    'xiao',
    'hulusi',
    'bawu',
    'suona',
    'sheng',
    'erhu',
    'matouqin',
    'bianzhong',
  ]);
  const leadIsFolk = leadHint ? folkLeadSet.has(leadHint) : false;
  const activeStyle = leadHint ? STYLE_RULES.find((r) => r.leads.has(leadHint)) : undefined;

  // Normalize measured descriptors onto 0..1 feature axes
  const feat = {
    centroid: clamp01((profile.avgCentroidHz - 300) / 3700),
    rolloff: clamp01((profile.avgRolloffHz - 800) / 5700),
    flatness: clamp01(profile.avgFlatness / 0.35),
    attack: clamp01(profile.avgAttack),
    sustain: clamp01(profile.avgSustain),
    upperHarm: clamp01(profile.avgUpperHarmRatio),
    oddBias: clamp01(profile.avgOddRatio),
    vibrato: clamp01(profile.avgVibratoCents / 35),
  };

  const scored: { proto: AcousticPrototype; dist: number }[] = [];

  for (const p of PROTOTYPES) {
    if (!p.roles.includes(role)) continue;
    // Piano on bass role is reserved for piano-led arrangements so rock/pop bass tracks stay bass instruments
    if (role === 'bass' && ACOUSTIC_PIANO_BASS.has(p.id) && !leadIsPiano) {
      continue;
    }
    // Keep specialized Chinese folk timbres reserved for clearly pentatonic / folk-led arrangements
    if (p.folkOnly && !isPentatonicFolk && !leadIsFolk) continue;

    // Register penalty: check both average register AND extreme out-of-range notes
    let regPen = 0;
    if (profile.avgMidi < p.midiRange[0]) {
      regPen += ((p.midiRange[0] - profile.avgMidi) / 12) * 0.48;
    } else if (profile.avgMidi > p.midiRange[1]) {
      regPen += ((profile.avgMidi - p.midiRange[1]) / 12) * 0.48;
    }
    if (profile.maxMidi > p.midiRange[1] + 5 && WIND_BRASS_MONO.has(p.id)) {
      regPen += ((profile.maxMidi - p.midiRange[1] - 5) / 12) * 0.35;
    }
    if (profile.minMidi < p.midiRange[0] - 5 && WIND_BRASS_MONO.has(p.id)) {
      regPen += ((p.midiRange[0] - 5 - profile.minMidi) / 12) * 0.25;
    }

    // Weighted acoustic distance across all 8 timbre dimensions
    const dCent = (feat.centroid - p.centroid) * 1.35;
    const dRoll = (feat.rolloff - p.rolloff) * 1.1;
    const dFlat = (feat.flatness - p.flatness) * 1.05;
    const dAtt = (feat.attack - p.attack) * 1.45;
    const dSus = (feat.sustain - p.sustain) * 1.6;
    const dHarm = (feat.upperHarm - p.upperHarm) * 1.25;
    const dOdd = (feat.oddBias - p.oddBias) * 0.95;
    const dVib = (feat.vibrato - p.vibrato) * 1.55;

    const rawAcousticDist = Math.sqrt(
      dCent * dCent +
        dRoll * dRoll +
        dFlat * dFlat +
        dAtt * dAtt +
        dSus * dSus +
        dHarm * dHarm +
        dOdd * dOdd +
        dVib * dVib
    );

    // Tiered conservatism guard: prevent niche/exotic instruments from being hallucinated onto ordinary songs.
    // Core mainstream instruments have zero penalty; contextual instruments need style/acoustic support;
    // specialty instruments require an unmistakable acoustic signature or remain as optional alternatives.
    const tier = getAutoMatchTier(p.id);
    let tierPenalty = 0;
    if (tier === 'contextual') {
      const styleSupported =
        (p.folkOnly && isPentatonicFolk) ||
        (role === 'harmony' && Boolean(activeStyle?.harmonyBonus.has(p.id))) ||
        (role === 'bass' && Boolean(activeStyle?.bassBonus.has(p.id))) ||
        ((p.id === 'chiptune_lead' || p.id === 'chiptune_square') &&
          profile.avgOddRatio >= 0.82 &&
          profile.avgFlatness <= 0.05 &&
          profile.avgAttack >= 0.84);
      tierPenalty = styleSupported ? 0 : 0.24;
    } else if (tier === 'specialty') {
      tierPenalty = p.folkOnly && isPentatonicFolk ? 0.34 : 0.62;
    }

    let dist = rawAcousticDist + regPen + tierPenalty + (p.nichePenalty ?? 0);

    // Physical acoustics coherence: wide-range polyphonic percussive zero-vibrato music is keyboard/piano, not wind/brass
    if (isWidePolyKeyboardLike) {
      if (CORE_PIANO_FAMILY.has(p.id)) {
        dist -= 0.34;
      } else if (p.id === 'bright_pop_piano' || p.id === 'upright_piano' || p.id === 'dx7_ep') {
        dist -= 0.2;
      } else if (WIND_BRASS_MONO.has(p.id)) {
        dist += 0.38;
      } else if ((p.id === 'lofi_keys' || p.id === 'tape_piano') && profile.avgVibratoCents <= 6) {
        dist += 0.18;
      }
    }

    // Avoid choosing heavily detuned dark EDM Reese bass unless the source has synth/vibrato/distortion traits
    if (
      p.id === 'synth_reese_bass' &&
      profile.avgVibratoCents < 12 &&
      leadHint !== 'synth_lead' &&
      leadHint !== 'synth_supersaw' &&
      leadHint !== 'future_bass_chord'
    ) {
      dist += 0.38;
    }

    // Musical style coherence bonuses
    if (p.folkOnly && isPentatonicFolk) {
      dist -= 0.42;
    }
    if (role === 'harmony' && leadHint) {
      if (leadIsPiano && p.id === leadHint) {
        dist -= 0.32;
      } else if (SOLO_POLYPHONIC_INSTRUMENTS.has(leadHint) && p.id === leadHint) {
        dist -= 0.28;
      }
      if (activeStyle?.harmonyBonus.has(p.id)) {
        dist -= 0.16;
      }
    }
    if (role === 'bass' && leadHint) {
      if (leadIsPiano && ACOUSTIC_PIANO_BASS.has(p.id)) {
        dist -= p.id === leadHint ? 0.45 : 0.32;
      }
      if (activeStyle?.bassBonus.has(p.id)) {
        dist -= 0.16;
      }
    }

    scored.push({ proto: p, dist });
  }

  scored.sort((a, b) => a.dist - b.dist);
  const winner = scored[0]?.proto;
  if (!winner) {
    return {
      instrument: role === 'bass' ? 'electric_bass' : 'grand_piano',
      reason: '默认均衡还原音色',
      alternatives: ['felt_piano', 'electric_piano', 'acoustic_guitar'],
    };
  }

  const alternatives: InstrumentId[] = [];
  for (let i = 1; i < scored.length && alternatives.length < 3; i++) {
    const id = scored[i].proto.id;
    if (id !== winner.id && !alternatives.includes(id)) {
      alternatives.push(id);
    }
  }

  return {
    instrument: winner.id,
    reason: winner.reason,
    alternatives,
  };
}

const ORCHESTRAL_LEADS = new Set<InstrumentId>([
  'violin',
  'viola',
  'cello',
  'string_ensemble',
  'chamber_strings',
  'staccato_strings',
  'french_horn',
  'brass_section',
  'choir_pad',
  'choir_aah',
  'epic_choir',
  'war_horn',
  'cinematic_braam',
  'timpani',
]);
const CHINESE_WAR_LEADS = new Set<InstrumentId>([
  'suona',
  'jinghu',
  'war_horn',
]);
const INDUSTRIAL_WAR_LEADS = new Set<InstrumentId>([
  'kamancheh',
  'mizmar',
  'electric_cello',
  'tactical_pulse_synth',
  'cinematic_braam',
  'hybrid_epic_bass',
]);
const EDM_LEADS = new Set<InstrumentId>([
  'synth_lead',
  'synth_supersaw',
  'future_bass_chord',
  'synth_pluck',
  'synth_arp_bell',
  'vocal_chop_lead',
  'phonk_cowbell',
]);
const JAZZ_LEADS = new Set<InstrumentId>([
  'alto_sax',
  'tenor_sax',
  'soprano_sax',
  'muted_trumpet',
  'jazz_guitar',
  'vibraphone',
  'upright_bass',
  'bandoneon',
]);
const LOFI_LEADS = new Set<InstrumentId>([
  'lofi_keys',
  'tape_piano',
  'rhodes_pad',
]);

/**
 * Selects the best matching percussion kit among all 8 drum & percussion kits:
 * - tanggu (Chinese folk percussion on pentatonic folk music)
 * - drum_orchestral_taiko (Epic taiko & orchestral percussion)
 * - drum_808 (TR-808 booming sub kick / trap / hip-hop)
 * - latin_percussion (Mid-band hand drums conga / bongo / shaker)
 * - drum_edm_909 (TR-909 punchy EDM / House / Techno kit)
 * - drum_jazz_brush (Wire brush snare & sizzle ride acoustic jazz kit)
 * - drum_lofi_vinyl (Dark dusty rolled-off Lo-Fi hip-hop kit)
 * - drum_kit (Standard acoustic pop/rock drum kit)
 */
export function matchDrumKitInstrument(features: DrumTimbreFeatures): InstrumentMatchResult {
  const punchKick = features.punchKickRatio ?? 0;
  const brushNoise = features.brushNoiseRatio ?? 0;
  const lofiDark = features.lofiDarkRatio ?? 0;
  const epicBoom = features.epicLowBoomRatio ?? 0;
  const lead = features.leadHint;

  if (
    features.subKickTailRatio < 0.56 &&
    lead !== undefined &&
    INDUSTRIAL_WAR_LEADS.has(lead) &&
    epicBoom >= 0.45
  ) {
    return {
      instrument: 'drum_industrial_war',
      reason: '检测到厚重战术亚低频冲击与工业军事打击质地，匹配现代战争工业战鼓',
      alternatives: ['drum_orchestral_taiko', 'drum_kit', 'drum_808'],
    };
  }

  if (
    features.subKickTailRatio < 0.56 &&
    ((lead !== undefined && CHINESE_WAR_LEADS.has(lead) && epicBoom >= 0.45) ||
      (features.pentatonicRatio >= 0.72 && epicBoom >= 0.58))
  ) {
    return {
      instrument: 'chinese_war_drums',
      reason: '检测到厚重战鼓震荡与国风史诗高动态打击，匹配国风史诗战鼓大锣',
      alternatives: ['drum_orchestral_taiko', 'tanggu', 'drum_kit'],
    };
  }

  if (features.pentatonicRatio >= 0.87 && features.subKickTailRatio < 0.45) {
    return {
      instrument: 'tanggu',
      reason: `五声国风旋律叠加打击瞬态 (${Math.round(features.percussiveRatio * 100)}%)，匹配中国堂鼓打击`,
      alternatives: ['drum_orchestral_taiko', 'drum_kit', 'latin_percussion'],
    };
  }

  if (
    features.subKickTailRatio < 0.56 &&
    ((epicBoom >= 0.62 && features.highHatRatio < 0.12) ||
      (lead !== undefined && ORCHESTRAL_LEADS.has(lead) && epicBoom >= 0.48 && features.highHatRatio < 0.18))
  ) {
    return {
      instrument: 'drum_orchestral_taiko',
      reason: '检测到厚重低频大鼓震荡与史诗交响空间感，匹配史诗太鼓与交响打击',
      alternatives: ['tanggu', 'drum_kit', 'drum_808'],
    };
  }

  if (features.subKickTailRatio >= 0.56) {
    return {
      instrument: 'drum_808',
      reason: '检测到长尾超低频 Sub 底鼓特征，匹配 TR-808 电子鼓组',
      alternatives: ['drum_edm_909', 'drum_lofi_vinyl', 'drum_kit'],
    };
  }

  if (features.midHandDrumRatio >= 0.58 && features.subKickTailRatio < 0.25) {
    return {
      instrument: 'latin_percussion',
      reason: '检测到中频手鼓与沙锤节奏能量，匹配拉丁手鼓打击',
      alternatives: ['drum_jazz_brush', 'drum_kit', 'tanggu'],
    };
  }

  if (
    (punchKick >= 0.38 && features.highHatRatio >= 0.32 && (features.bpm ?? 110) >= 116) ||
    (lead !== undefined && EDM_LEADS.has(lead) && punchKick >= 0.28 && features.highHatRatio >= 0.22) ||
    (features.subKickTailRatio >= 0.3 && features.highHatRatio >= 0.36 && punchKick >= 0.32)
  ) {
    return {
      instrument: 'drum_edm_909',
      reason: '检测到强冲击力舞曲底鼓与明亮金属踩镲，匹配 TR-909 电音舞曲鼓组',
      alternatives: ['drum_808', 'drum_kit', 'drum_lofi_vinyl'],
    };
  }

  if (
    (brushNoise >= 0.42 && punchKick < 0.22 && features.midHandDrumRatio < 0.42) ||
    (lead !== undefined && JAZZ_LEADS.has(lead) && brushNoise >= 0.3 && punchKick < 0.26)
  ) {
    return {
      instrument: 'drum_jazz_brush',
      reason: '检测到轻柔刷鼓沙响与细腻铜镲泛音，匹配爵士刷鼓套件',
      alternatives: ['drum_kit', 'latin_percussion', 'drum_lofi_vinyl'],
    };
  }

  if (
    (lofiDark >= 0.68 && features.highHatRatio < 0.12 && features.subKickTailRatio >= 0.18) ||
    (lead !== undefined && LOFI_LEADS.has(lead) && features.highHatRatio < 0.16 && lofiDark >= 0.52)
  ) {
    return {
      instrument: 'drum_lofi_vinyl',
      reason: '检测到压暗复古黑胶底鼓与暖糊军鼓质感，匹配 Lo-Fi 复古采样鼓组',
      alternatives: ['drum_808', 'drum_jazz_brush', 'drum_kit'],
    };
  }

  return {
    instrument: 'drum_kit',
    reason: `检测到清晰流行/摇滚鼓组瞬态 (${Math.round(features.percussiveRatio * 100)}%)，匹配原声爵士鼓组`,
    alternatives: ['drum_edm_909', 'drum_jazz_brush', 'drum_808'],
  };
}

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
}

export interface InstrumentMatchResult {
  instrument: InstrumentId;
  reason: string;
  alternatives: InstrumentId[];
}

export type TrackRole = 'melody' | 'harmony' | 'bass' | 'piano';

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
  reason: string;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const PROTOTYPES: AcousticPrototype[] = [
  // ===== Keyboards & Pianos =====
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
    roles: ['melody', 'harmony'],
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

  // ===== Guitars & Plucked =====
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

  // ===== Solo Vocals & Choir =====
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

  // ===== Strings =====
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

  // ===== Winds & Brass =====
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

  // ===== Mallets & Bells =====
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

  // ===== Basses =====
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

  // ===== Chinese Folk (boosted when pentatonicRatio is high) =====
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

  // ===== Electronic & Synths =====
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
 * Classifies a track's measured acoustic timbre profile against our 88-instrument library,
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
      alternatives: role === 'bass' ? ['upright_bass', 'synth_sub_bass', 'cello'] : ['felt_piano', 'electric_piano', 'acoustic_guitar'],
    };
  }

  const isPentatonicFolk = profile.pentatonicRatio >= 0.87 && profile.noteCount >= 8;
  const pitchSpan = Math.max(0, profile.maxMidi - profile.minMidi);
  const isWidePolyKeyboardLike =
    profile.avgVibratoCents <= 10 &&
    profile.percussiveRatio >= 0.18 &&
    (profile.polyphonyDensity >= 1.65 || pitchSpan >= 34);
  const leadIsPiano =
    leadHint === 'grand_piano' ||
    leadHint === 'felt_piano' ||
    leadHint === 'electric_piano';

  const WIND_BRASS_MONO = new Set<InstrumentId>([
    'french_horn',
    'trumpet',
    'tuba',
    'flute',
    'pan_flute',
    'ocarina',
    'clarinet',
    'oboe',
    'alto_sax',
    'tenor_sax',
    'harmonica',
  ]);
  const PIANO_FAMILY = new Set<InstrumentId>(['grand_piano', 'felt_piano', 'electric_piano']);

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
    if (role === 'bass' && (p.id === 'grand_piano' || p.id === 'felt_piano') && !leadIsPiano) {
      continue;
    }
    // Keep specialized Chinese folk timbres reserved for clearly pentatonic / folk-led arrangements
    const leadIsFolk =
      leadHint === 'guzheng' ||
      leadHint === 'guqin' ||
      leadHint === 'pipa' ||
      leadHint === 'dizi' ||
      leadHint === 'xiao' ||
      leadHint === 'erhu';
    if (p.folkOnly && !isPentatonicFolk && !leadIsFolk) continue;

    // Register penalty: check both average register AND extreme out-of-range notes (e.g. D6 on a French Horn!)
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

    let dist = Math.sqrt(
      dCent * dCent +
        dRoll * dRoll +
        dFlat * dFlat +
        dAtt * dAtt +
        dSus * dSus +
        dHarm * dHarm +
        dOdd * dOdd +
        dVib * dVib
    ) + regPen;

    // Physical acoustics coherence: wide-range polyphonic percussive zero-vibrato music is keyboard/piano, not wind/brass!
    if (isWidePolyKeyboardLike) {
      if (PIANO_FAMILY.has(p.id)) {
        dist -= 0.34;
      } else if (WIND_BRASS_MONO.has(p.id)) {
        dist += 0.38;
      } else if (p.id === 'lofi_keys' && profile.avgVibratoCents <= 6) {
        dist += 0.18;
      }
    }
    // Avoid choosing heavily detuned dark EDM Reese bass unless the source actually has synth/vibrato/distortion traits
    if (p.id === 'synth_reese_bass' && profile.avgVibratoCents < 12 && leadHint !== 'synth_lead' && leadHint !== 'synth_supersaw') {
      dist += 0.38;
    }

    // Musical style coherence bonuses
    if (p.folkOnly && isPentatonicFolk) {
      dist -= 0.42; // strongly reward authentic Chinese folk match on pentatonic melodies!
    }
    if (role === 'harmony' && leadHint) {
      if (leadIsPiano && p.id === leadHint) {
        dist -= 0.32;
      }
      if ((leadHint === 'violin' || leadHint === 'flute' || leadHint === 'oboe') && (p.id === 'string_ensemble' || p.id === 'harp' || p.id === 'felt_piano')) {
        dist -= 0.16;
      }
      if ((leadHint === 'lead_vocal_soprano' || leadHint === 'lead_vocal_tenor') && (p.id === 'grand_piano' || p.id === 'felt_piano' || p.id === 'electric_piano' || p.id === 'acoustic_guitar')) {
        dist -= 0.14;
      }
      if ((leadHint === 'overdrive_guitar' || leadHint === 'metal_guitar') && (p.id === 'overdrive_guitar' || p.id === 'electric_guitar' || p.id === 'hammond_organ')) {
        dist -= 0.14;
      }
    }
    if (role === 'bass' && leadHint) {
      if (leadIsPiano && (p.id === 'grand_piano' || p.id === 'felt_piano')) {
        dist -= p.id === leadHint ? 0.45 : 0.32;
      }
      if ((leadHint === 'violin' || leadHint === 'flute' || leadHint === 'string_ensemble') && p.id === 'cello') {
        dist -= 0.18;
      }
      if ((leadHint === 'alto_sax' || leadHint === 'tenor_sax' || leadHint === 'jazz_guitar') && p.id === 'upright_bass') {
        dist -= 0.16;
      }
      if ((leadHint === 'synth_lead' || leadHint === 'synth_supersaw') && (p.id === 'synth_sub_bass' || p.id === 'synth_reese_bass')) {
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

/**
 * Selects the best matching percussion kit among our 4 complete drum kits:
 * - drum_808 (TR-808 booming sub kick / hip-hop / EDM)
 * - tanggu (Chinese folk percussion on pentatonic folk music)
 * - latin_percussion (mid-band hand drums conga/bongo/shaker)
 * - drum_kit (standard acoustic pop/rock/jazz kit)
 */
export function matchDrumKitInstrument(features: DrumTimbreFeatures): InstrumentMatchResult {
  if (features.pentatonicRatio >= 0.87 && features.subKickTailRatio < 0.45) {
    return {
      instrument: 'tanggu',
      reason: `五声国风旋律叠加打击瞬态 (${Math.round(features.percussiveRatio * 100)}%)，匹配中国堂鼓打击`,
      alternatives: ['drum_kit', 'latin_percussion', 'drum_808'],
    };
  }
  if (features.subKickTailRatio >= 0.56) {
    return {
      instrument: 'drum_808',
      reason: '检测到长尾超低频 Sub 底鼓特征，匹配 TR-808 电子鼓组',
      alternatives: ['drum_kit', 'latin_percussion', 'tanggu'],
    };
  }
  if (features.midHandDrumRatio >= 0.58 && features.subKickTailRatio < 0.25) {
    return {
      instrument: 'latin_percussion',
      reason: '检测到中频手鼓与沙锤节奏能量，匹配拉丁手鼓打击',
      alternatives: ['drum_kit', 'tanggu', 'drum_808'],
    };
  }
  return {
    instrument: 'drum_kit',
    reason: `检测到清晰流行/摇滚鼓组瞬态 (${Math.round(features.percussiveRatio * 100)}%)，匹配原声爵士鼓组`,
    alternatives: ['drum_808', 'latin_percussion', 'tanggu'],
  };
}

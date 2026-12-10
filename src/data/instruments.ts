import { InstrumentCategory, InstrumentDefinition, InstrumentId } from '../types/music';

export const CATEGORY_META: Record<
  InstrumentCategory,
  { label: string; subtitle: string; badgeClass: string }
> = {
  modern: {
    label: '现代流行',
    subtitle: '电钢 · 吉他 · 贝斯 · 合成器 · 爵士鼓',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
  classical: {
    label: '古典管弦',
    subtitle: '三角钢琴 · 弦乐 · 木管 · 竖琴',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
  folk: {
    label: '国风民乐',
    subtitle: '古筝 · 竹笛 · 琵琶 · 二胡 · 编钟 · 堂鼓',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
};

export const INSTRUMENTS: InstrumentDefinition[] = [
  // ===== Classical Orchestra =====
  {
    id: 'grand_piano',
    name: '音乐会三角钢琴',
    englishName: 'Concert Grand Piano',
    category: 'classical',
    shortLabel: '钢琴',
    description: '多泛音共鸣与琴槌瞬态，宽广音域，适合独奏与全能伴奏',
    gmProgram: 0,
    defaultClef: 'grand',
    range: [21, 108],
    accentColor: '#f59e0b',
  },
  {
    id: 'violin',
    name: '小提琴',
    englishName: 'Violin',
    category: 'classical',
    shortLabel: '小提琴',
    description: '温暖擦弦共振峰与自然揉弦，明亮柔美的弦乐主旋律',
    gmProgram: 40,
    defaultClef: 'treble',
    range: [55, 100],
    accentColor: '#fb7185',
    defaultStrings: [55, 62, 69, 76], // G3 D4 A4 E5
  },
  {
    id: 'cello',
    name: '大提琴',
    englishName: 'Cello',
    category: 'classical',
    shortLabel: '大提琴',
    description: '浑厚深沉的木质琴箱共鸣，适合低音旋律与弦乐铺底',
    gmProgram: 42,
    defaultClef: 'bass',
    range: [36, 76],
    accentColor: '#d97706',
    defaultStrings: [36, 43, 50, 57], // C2 G2 D3 A3
  },
  {
    id: 'flute',
    name: '交响长笛',
    englishName: 'Concert Flute',
    category: 'classical',
    shortLabel: '长笛',
    description: '清澈气声起音与纯净泛音，灵动通透的高音木管',
    gmProgram: 73,
    defaultClef: 'treble',
    range: [60, 96],
    accentColor: '#38bdf8',
  },
  {
    id: 'clarinet',
    name: '单簧管',
    englishName: 'Clarinet',
    category: 'classical',
    shortLabel: '单簧管',
    description: '奇次泛音主导的圆润木管音色，中低音温暖富有表现力',
    gmProgram: 71,
    defaultClef: 'treble',
    range: [50, 91],
    accentColor: '#a78bfa',
  },
  {
    id: 'harp',
    name: '竖琴',
    englishName: 'Orchestral Harp',
    category: 'classical',
    shortLabel: '竖琴',
    description: '轻盈拨弦与晶莹余韵，适合分解和弦与梦幻琶音',
    gmProgram: 46,
    defaultClef: 'grand',
    range: [36, 96],
    accentColor: '#facc15',
    defaultStrings: [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72],
  },

  // ===== Modern Band =====
  {
    id: 'electric_piano',
    name: '电钢琴 Rhodes',
    englishName: 'Electric Piano',
    category: 'modern',
    shortLabel: '电钢',
    description: '柔和铃音音叉泛音与微颤音，流行、爵士与 Lo-Fi 灵魂音色',
    gmProgram: 4,
    defaultClef: 'grand',
    range: [28, 103],
    accentColor: '#60a5fa',
  },
  {
    id: 'acoustic_guitar',
    name: '原声木吉他',
    englishName: 'Acoustic Guitar',
    category: 'modern',
    shortLabel: '木吉他',
    description: 'Karplus-Strong 拨弦物理建模与木箱共鸣，支持扫弦演奏',
    gmProgram: 25,
    defaultClef: 'treble',
    range: [40, 84],
    accentColor: '#fb923c',
    defaultStrings: [40, 45, 50, 55, 59, 64], // E2 A2 D3 G3 B3 E4
  },
  {
    id: 'electric_guitar',
    name: '电吉他',
    englishName: 'Electric Guitar',
    category: 'modern',
    shortLabel: '电吉他',
    description: '清亮微过载拾音器音色与箱体均衡，适合流行与摇滚 Riff',
    gmProgram: 27,
    defaultClef: 'treble',
    range: [40, 88],
    accentColor: '#f43f5e',
    defaultStrings: [40, 45, 50, 55, 59, 64],
  },
  {
    id: 'electric_bass',
    name: '电贝斯',
    englishName: 'Electric Bass',
    category: 'modern',
    shortLabel: '贝斯',
    description: '饱满弹性的低频基音与指弹拨弦颗粒感，稳固整曲律动',
    gmProgram: 33,
    defaultClef: 'bass',
    range: [28, 67],
    accentColor: '#34d399',
    defaultStrings: [28, 33, 38, 43], // E1 A1 D2 G2
  },
  {
    id: 'synth_lead',
    name: '模拟合成主音',
    englishName: 'Analog Synth Lead',
    category: 'modern',
    shortLabel: '合成主音',
    description: '双失谐锯齿波与滤波包络，现代电子与流行亮点旋律',
    gmProgram: 80,
    defaultClef: 'treble',
    range: [36, 96],
    accentColor: '#22d3ee',
  },
  {
    id: 'synth_pad',
    name: '氛围合成铺底',
    englishName: 'Warm Synth Pad',
    category: 'modern',
    shortLabel: '氛围铺底',
    description: '三声部宽立体声柔缓铺底，营造空间感与饱满和声织体',
    gmProgram: 89,
    defaultClef: 'grand',
    range: [36, 91],
    accentColor: '#c084fc',
  },
  {
    id: 'drum_kit',
    name: '爵士鼓组',
    englishName: 'Acoustic Drum Kit',
    category: 'modern',
    shortLabel: '爵士鼓',
    description: '底鼓、军鼓、踩镲、通鼓与吊镲全套物理合成打击乐',
    gmProgram: 128,
    isPercussion: true,
    defaultClef: 'percussion',
    range: [35, 60],
    accentColor: '#f97316',
  },

  // ===== Chinese Folk =====
  {
    id: 'guzheng',
    name: '古筝',
    englishName: 'Guzheng',
    category: 'folk',
    shortLabel: '古筝',
    description: '清脆金石余韵与微吟揉滑音，支持刮奏滑弦体验国风意境',
    gmProgram: 107,
    defaultClef: 'grand',
    range: [38, 93],
    accentColor: '#ec4899',
    // Classic D major pentatonic 15-string subset for interactive glissando!
    defaultStrings: [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83],
  },
  {
    id: 'dizi',
    name: '江南竹笛',
    englishName: 'Bamboo Dizi',
    category: 'folk',
    shortLabel: '竹笛',
    description: '清亮悠扬的竹管吹奏与标志性笛膜高频脆鸣共鸣',
    gmProgram: 72,
    defaultClef: 'treble',
    range: [62, 98],
    accentColor: '#2dd4bf',
  },
  {
    id: 'pipa',
    name: '琵琶',
    englishName: 'Pipa',
    category: 'folk',
    shortLabel: '琵琶',
    description: '大珠小珠落玉盘般的清脆弹挑颗粒感与中高频共振',
    gmProgram: 105,
    defaultClef: 'treble',
    range: [45, 88],
    accentColor: '#f472b6',
    defaultStrings: [45, 50, 52, 57], // A2 D3 E3 A3
  },
  {
    id: 'erhu',
    name: '二胡',
    englishName: 'Erhu',
    category: 'folk',
    shortLabel: '二胡',
    description: '蟒皮琴筒鼻音共振与宛转滑音揉弦，极富叙事张力',
    gmProgram: 110,
    defaultClef: 'treble',
    range: [62, 96],
    accentColor: '#ef4444',
    defaultStrings: [62, 69], // D4 A4
  },
  {
    id: 'bianzhong',
    name: '曾侯乙编钟',
    englishName: 'Bronze Bianzhong',
    category: 'folk',
    shortLabel: '编钟',
    description: '非谐青铜钟体模态合成，庄严古雅的泛音拍频余韵',
    gmProgram: 14,
    defaultClef: 'grand',
    range: [48, 91],
    accentColor: '#eab308',
  },
  {
    id: 'tanggu',
    name: '中国堂鼓打击',
    englishName: 'Chinese Percussion',
    category: 'folk',
    shortLabel: '民乐鼓',
    description: '浑厚堂鼓、清脆木鱼、锣镲与梆子，为国风合奏注入节拍骨架',
    gmProgram: 116,
    isPercussion: true,
    defaultClef: 'percussion',
    range: [35, 60],
    accentColor: '#dc2626',
  },
  // ===== 扩展音色：合成器与打击律音 =====
  {
    id: 'synth_supersaw',
    name: '超级锯齿主音',
    englishName: 'Supersaw Lead',
    category: 'modern',
    shortLabel: '主音',
    description: '五层失谐锯齿叠加低通扫频，厚实的电子主旋律与和弦刺音',
    gmProgram: 81,
    defaultClef: 'treble',
    range: [36, 96],
    accentColor: '#22c55e',
  },
  {
    id: 'synth_fm_bell',
    name: 'FM 钟琴',
    englishName: 'FM Bell',
    category: 'modern',
    shortLabel: '钟琴',
    description: '双算子频率调制产生非谐分音，清澈带金属感的钟声与琶音点缀',
    gmProgram: 11,
    defaultClef: 'treble',
    range: [48, 96],
    accentColor: '#38bdf8',
  },
  {
    id: 'synth_sub_bass',
    name: '次低音合成贝斯',
    englishName: 'Sub Bass',
    category: 'modern',
    shortLabel: '次低音',
    description: '正弦基频加方波谐波，收紧的包络与低通下限，托住整首低频',
    gmProgram: 38,
    defaultClef: 'bass',
    range: [24, 60],
    accentColor: '#a855f7',
  },
  {
    id: 'synth_warm_pad',
    name: '暖光铺底',
    englishName: 'Warm Pad',
    category: 'modern',
    shortLabel: '铺底',
    description: '慢起音三角波簇与缓慢开合的低通，长音铺底不抢主旋律',
    gmProgram: 89,
    defaultClef: 'treble',
    range: [36, 96],
    accentColor: '#fb923c',
  },
  {
    id: 'guqin',
    name: '古琴',
    englishName: 'Guqin',
    category: 'folk',
    shortLabel: '古琴',
    description: '散音沉厚、按音带滑，泛音清透，擅长留白与吟猱',
    gmProgram: 108,
    defaultClef: 'treble',
    range: [48, 84],
    accentColor: '#78716c',
    defaultStrings: [48, 55],
  },
  {
    id: 'marimba',
    name: '马林巴',
    englishName: 'Marimba',
    category: 'classical',
    shortLabel: '马林巴',
    description: '木质琴键的四次分音与柔和槌击，圆润的律音线条',
    gmProgram: 12,
    defaultClef: 'grand',
    range: [45, 96],
    accentColor: '#d97706',
  },
];

export const INSTRUMENT_MAP: Record<InstrumentId, InstrumentDefinition> = INSTRUMENTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<InstrumentId, InstrumentDefinition>
);

export interface DrumPadSpec {
  midi: number;
  name: string;
  shortName: string;
  keyHint: string;
  color: string;
}

export const DRUM_KIT_PADS: DrumPadSpec[] = [
  { midi: 36, name: '底鼓 Kick', shortName: 'Kick', keyHint: 'Z', color: '#f97316' },
  { midi: 38, name: '军鼓 Snare', shortName: 'Snare', keyHint: 'X', color: '#ef4444' },
  { midi: 42, name: '闭镲 Closed HH', shortName: 'CHH', keyHint: 'C', color: '#eab308' },
  { midi: 46, name: '开镲 Open HH', shortName: 'OHH', keyHint: 'V', color: '#facc15' },
  { midi: 45, name: '低通鼓 Low Tom', shortName: 'L-Tom', keyHint: 'B', color: '#38bdf8' },
  { midi: 48, name: '高通鼓 Hi Tom', shortName: 'H-Tom', keyHint: 'N', color: '#60a5fa' },
  { midi: 49, name: '吊镲 Crash', shortName: 'Crash', keyHint: 'M', color: '#a855f7' },
  { midi: 51, name: '叮叮镲 Ride', shortName: 'Ride', keyHint: ',', color: '#ec4899' },
];

export const TANGGU_PADS: DrumPadSpec[] = [
  { midi: 36, name: '大堂鼓心', shortName: '大鼓', keyHint: 'Z', color: '#dc2626' },
  { midi: 38, name: '鼓边击梆', shortName: '鼓边', keyHint: 'X', color: '#f97316' },
  { midi: 42, name: '清脆木鱼', shortName: '木鱼', keyHint: 'C', color: '#eab308' },
  { midi: 46, name: '小钹碰铃', shortName: '碰铃', keyHint: 'V', color: '#fbbf24' },
  { midi: 45, name: '中堂鼓', shortName: '中鼓', keyHint: 'B', color: '#ef4444' },
  { midi: 48, name: '高音梆子', shortName: '梆子', keyHint: 'N', color: '#f59e0b' },
  { midi: 49, name: '大锣余韵', shortName: '大锣', keyHint: 'M', color: '#d97706' },
  { midi: 51, name: '云锣清响', shortName: '云锣', keyHint: ',', color: '#ec4899' },
];

export function mapGmProgramToInstrument(program: number, isChannel10 = false): InstrumentId {
  if (isChannel10) return 'drum_kit';
  if (program <= 3) return 'grand_piano';
  if (program <= 7) return 'electric_piano';
  if (program <= 15) return 'bianzhong';
  if (program <= 23) return 'electric_piano';
  if (program <= 25) return 'acoustic_guitar';
  if (program <= 31) return 'electric_guitar';
  if (program <= 39) return 'electric_bass';
  if (program === 40 || program === 41) return 'violin';
  if (program === 42 || program === 43) return 'cello';
  if (program === 46) return 'harp';
  if (program <= 55) return 'violin';
  if (program <= 63) return 'synth_lead';
  if (program === 71) return 'clarinet';
  if (program === 72) return 'dizi';
  if (program <= 79) return 'flute';
  if (program <= 87) return 'synth_lead';
  if (program <= 95) return 'synth_pad';
  if (program === 105) return 'pipa';
  if (program === 107) return 'guzheng';
  if (program === 110) return 'erhu';
  if (program >= 112 && program <= 119) return 'tanggu';
  return 'grand_piano';
}

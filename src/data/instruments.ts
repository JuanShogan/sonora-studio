import { InstrumentCategory, InstrumentDefinition, InstrumentId } from '../types/music';

export const CATEGORY_META: Record<
  InstrumentCategory,
  { label: string; subtitle: string; badgeClass: string }
> = {
  modern: {
    label: '流行与爵士',
    subtitle: '电钢 · 木/电/古典吉他 · 尤克里里 · 贝斯 · 萨克斯 · 风琴 · 爵士鼓',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
  classical: {
    label: '古典管弦',
    subtitle: '三角钢琴 · 管风琴 · 弦乐群 · 铜管 · 木管 · 竖琴 · 颤音琴 · 八音盒',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
  folk: {
    label: '国风与世界',
    subtitle: '古筝 · 古琴 · 琵琶 · 扬琴 · 笛箫 · 唢呐 · 笙 · 二胡 · 马头琴 · 卡林巴 · 手碟',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
  electronic: {
    label: '电子合成',
    subtitle: '模拟主音 · 超级锯齿 · Future Pluck · 303 酸味贝斯 · 8-Bit · 合唱铺底 · TR-808',
    badgeClass: 'border-[color:var(--line-strong)] text-[color:var(--muted)]',
  },
};

export const INSTRUMENTS: InstrumentDefinition[] = [
  // ===== Classical Orchestra & Keyboard (16) =====
  {
    id: 'grand_piano',
    name: '音乐会三角钢琴',
    englishName: 'Concert Grand Piano',
    category: 'classical',
    shortLabel: '钢琴',
    description: '多泛音共鸣与琴槌瞬态，宽广音域与力度明暗变化，适合独奏与全能伴奏',
    gmProgram: 0,
    defaultClef: 'grand',
    range: [21, 108],
    accentColor: '#f59e0b',
  },
  {
    id: 'harpsichord',
    name: '巴洛克大键琴',
    englishName: 'Baroque Harpsichord',
    category: 'classical',
    shortLabel: '大键琴',
    description: '羽管拨弦清脆明亮的金属质感泛音，巴洛克复调与古风伴奏利器',
    gmProgram: 6,
    defaultClef: 'grand',
    range: [29, 89],
    accentColor: '#ca8a04',
  },
  {
    id: 'pipe_organ',
    name: '教堂管风琴',
    englishName: 'Cathedral Pipe Organ',
    category: 'classical',
    shortLabel: '管风琴',
    description: '多音栓宏伟和声叠加（16′+8′+4′+2⅔′），庄严震撼的教堂空间共鸣',
    gmProgram: 19,
    defaultClef: 'grand',
    range: [24, 96],
    accentColor: '#7c3aed',
  },
  {
    id: 'violin',
    name: '独奏小提琴',
    englishName: 'Solo Violin',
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
    name: '独奏大提琴',
    englishName: 'Solo Cello',
    category: 'classical',
    shortLabel: '大提琴',
    description: '浑厚深沉的木质琴箱共鸣，适合低音旋律与深情弦乐线条',
    gmProgram: 42,
    defaultClef: 'bass',
    range: [36, 76],
    accentColor: '#d97706',
    defaultStrings: [36, 43, 50, 57], // C2 G2 D3 A3
  },
  {
    id: 'string_ensemble',
    name: '交响弦乐群',
    englishName: 'Symphonic Strings',
    category: 'classical',
    shortLabel: '弦乐群',
    description: '多声部宽立体声交响合奏弦乐，绵密宏大的电影配乐与流行和声铺底',
    gmProgram: 48,
    defaultClef: 'grand',
    range: [36, 96],
    accentColor: '#e11d48',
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
    id: 'oboe',
    name: '双簧管',
    englishName: 'Orchestral Oboe',
    category: 'classical',
    shortLabel: '双簧管',
    description: '标志性双簧鼻音共振峰，细腻抒情、穿透力极佳的古典旋律木管',
    gmProgram: 68,
    defaultClef: 'treble',
    range: [58, 91],
    accentColor: '#8b5cf6',
  },
  {
    id: 'trumpet',
    name: '交响小号',
    englishName: 'Concert Trumpet',
    category: 'classical',
    shortLabel: '小号',
    description: '明亮辉煌的铜管张力滤波扫频与号嘴起音，辉煌史诗与爵士高光',
    gmProgram: 56,
    defaultClef: 'treble',
    range: [54, 86],
    accentColor: '#f59e0b',
  },
  {
    id: 'french_horn',
    name: '交响圆号',
    englishName: 'French Horn',
    category: 'classical',
    shortLabel: '圆号',
    description: '宏厚圆润的中音铜管共鸣，史诗电影配乐与宏大管弦和声核心',
    gmProgram: 60,
    defaultClef: 'treble',
    range: [41, 77],
    accentColor: '#b45309',
  },
  {
    id: 'harp',
    name: '交响竖琴',
    englishName: 'Orchestral Harp',
    category: 'classical',
    shortLabel: '竖琴',
    description: '轻盈拨弦与晶莹余韵，适合分解和弦与梦幻刮奏琶音',
    gmProgram: 46,
    defaultClef: 'grand',
    range: [36, 96],
    accentColor: '#facc15',
    defaultStrings: [48, 50, 52, 53, 55, 57, 59, 60, 62, 64, 65, 67, 69, 71, 72],
  },
  {
    id: 'marimba',
    name: '马林巴木琴',
    englishName: 'Concert Marimba',
    category: 'classical',
    shortLabel: '马林巴',
    description: '红木琴键四次分音与毛毡槌击，圆润跳动的木质律音线条',
    gmProgram: 12,
    defaultClef: 'grand',
    range: [45, 96],
    accentColor: '#d97706',
  },
  {
    id: 'vibraphone',
    name: '颤音琴',
    englishName: 'Jazz Vibraphone',
    category: 'classical',
    shortLabel: '颤音琴',
    description: '铝片清透金属长延音与标志性电动扇叶颤音，爵士与梦幻配乐绝配',
    gmProgram: 11,
    defaultClef: 'grand',
    range: [53, 89],
    accentColor: '#06b6d4',
  },
  {
    id: 'music_box',
    name: '八音盒',
    englishName: 'Music Box / Celesta',
    category: 'classical',
    shortLabel: '八音盒',
    description: '晶莹剔透的钢片音梳拨动余韵，纯真治愈的童话与抒情点缀',
    gmProgram: 10,
    defaultClef: 'treble',
    range: [57, 100],
    accentColor: '#ec4899',
  },
  {
    id: 'timpani',
    name: '交响定音鼓',
    englishName: 'Orchestral Timpani',
    category: 'classical',
    shortLabel: '定音鼓',
    description: '带明确音高的低音铜釜膜振动与重槌起音，为宏大乐章定调造势',
    gmProgram: 47,
    defaultClef: 'bass',
    range: [36, 60],
    accentColor: '#991b1b',
  },

  // ===== Modern Band & Jazz (12) =====
  {
    id: 'electric_piano',
    name: '电钢琴 Rhodes',
    englishName: 'Rhodes Electric Piano',
    category: 'modern',
    shortLabel: '电钢',
    description: '柔和铃音音叉泛音与经典颤音，流行、R&B、爵士与 Lo-Fi 灵魂音色',
    gmProgram: 4,
    defaultClef: 'grand',
    range: [28, 103],
    accentColor: '#60a5fa',
  },
  {
    id: 'acoustic_guitar',
    name: '原声木吉他',
    englishName: 'Steel Acoustic Guitar',
    category: 'modern',
    shortLabel: '木吉他',
    description: '钢弦 Karplus-Strong 拨弦物理建模与木箱共鸣，支持扫弦与六线谱',
    gmProgram: 25,
    defaultClef: 'treble',
    range: [40, 84],
    accentColor: '#fb923c',
    defaultStrings: [40, 45, 50, 55, 59, 64], // E2 A2 D3 G3 B3 E4
  },
  {
    id: 'nylon_guitar',
    name: '尼龙古典吉他',
    englishName: 'Classical Nylon Guitar',
    category: 'modern',
    shortLabel: '古典吉他',
    description: '温润柔和的尼龙弦指弹颗粒感与丰满共鸣箱，指弹与巴萨诺瓦必选',
    gmProgram: 24,
    defaultClef: 'treble',
    range: [40, 83],
    accentColor: '#d97706',
    defaultStrings: [40, 45, 50, 55, 59, 64],
  },
  {
    id: 'electric_guitar',
    name: '清音电吉他',
    englishName: 'Clean Electric Guitar',
    category: 'modern',
    shortLabel: '清音电吉他',
    description: '清亮微暖单线圈拾音器与箱体均衡，适合流行分解、Funk 与 City Pop',
    gmProgram: 27,
    defaultClef: 'treble',
    range: [40, 88],
    accentColor: '#f43f5e',
    defaultStrings: [40, 45, 50, 55, 59, 64],
  },
  {
    id: 'overdrive_guitar',
    name: '摇滚失真吉他',
    englishName: 'Overdrive Rock Guitar',
    category: 'modern',
    shortLabel: '失真吉他',
    description: '高增益电子管非对称饱和过载与双箱体滤波，炸裂摇滚 Riff 与强力 Solo',
    gmProgram: 29,
    defaultClef: 'treble',
    range: [40, 88],
    accentColor: '#dc2626',
    defaultStrings: [40, 45, 50, 55, 59, 64],
  },
  {
    id: 'ukulele',
    name: '尤克里里',
    englishName: 'Concert Ukulele',
    category: 'modern',
    shortLabel: '尤克里里',
    description: '轻快清亮的夏威夷四弦尼龙拨奏，阳光海岛与清新弹唱专属音色',
    gmProgram: 24,
    defaultClef: 'treble',
    range: [60, 88],
    accentColor: '#facc15',
    defaultStrings: [67, 60, 64, 69], // G4 C4 E4 A4
  },
  {
    id: 'electric_bass',
    name: '电贝斯',
    englishName: 'Finger Electric Bass',
    category: 'modern',
    shortLabel: '电贝斯',
    description: '饱满弹性的低频基音与指弹拨弦颗粒感，稳固整曲律动骨架',
    gmProgram: 33,
    defaultClef: 'bass',
    range: [28, 67],
    accentColor: '#34d399',
    defaultStrings: [28, 33, 38, 43], // E1 A1 D2 G2
  },
  {
    id: 'upright_bass',
    name: '立式低音提琴',
    englishName: 'Acoustic Upright Bass',
    category: 'modern',
    shortLabel: '原声贝斯',
    description: '浑厚木质拨弦 Pizzicato 与指肚触弦声，爵士三重奏与民谣黄金低音',
    gmProgram: 32,
    defaultClef: 'bass',
    range: [28, 64],
    accentColor: '#059669',
    defaultStrings: [28, 33, 38, 43],
  },
  {
    id: 'alto_sax',
    name: '爵士中音萨克斯',
    englishName: 'Jazz Alto Saxophone',
    category: 'modern',
    shortLabel: '萨克斯',
    description: '醇厚簧片共振峰、微滑起音与性感爵士揉弦，流行与夜色爵士独奏主角',
    gmProgram: 65,
    defaultClef: 'treble',
    range: [49, 85],
    accentColor: '#eab308',
  },
  {
    id: 'hammond_organ',
    name: '爵士风琴 B3',
    englishName: 'Hammond B3 Organ',
    category: 'modern',
    shortLabel: '爵士风琴',
    description: '经典拉杆谐波叠加、键击敲击感与旋转扬声器调制，灵魂乐与摇滚名器',
    gmProgram: 16,
    defaultClef: 'grand',
    range: [36, 96],
    accentColor: '#ea580c',
  },
  {
    id: 'accordion',
    name: '法式手风琴',
    englishName: 'French Musette Accordion',
    category: 'modern',
    shortLabel: '手风琴',
    description: '双簧片经典微失谐拍频与温润风箱呼吸感，浪漫香颂与民谣风情',
    gmProgram: 21,
    defaultClef: 'grand',
    range: [41, 89],
    accentColor: '#e11d48',
  },
  {
    id: 'drum_kit',
    name: '原声爵士鼓组',
    englishName: 'Acoustic Drum Kit',
    category: 'modern',
    shortLabel: '爵士鼓',
    description: '底鼓、军鼓、开闭踩镲、通鼓与吊镲全套物理建模打击乐',
    gmProgram: 128,
    isPercussion: true,
    defaultClef: 'percussion',
    range: [35, 60],
    accentColor: '#f97316',
  },

  // ===== Chinese Folk & World (14) =====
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
    defaultStrings: [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83],
  },
  {
    id: 'guqin',
    name: '古琴',
    englishName: 'Guqin (Silk Zither)',
    category: 'folk',
    shortLabel: '古琴',
    description: '丝弦拨奏散音沉厚、按音带吟猱微滑，空灵留白的文人清音',
    gmProgram: 108,
    defaultClef: 'grand',
    range: [41, 84],
    accentColor: '#78716c',
    defaultStrings: [48, 50, 53, 55, 57, 60, 62], // C3 D3 F3 G3 A3 C4 D4 (正调七弦)
  },
  {
    id: 'pipa',
    name: '琵琶',
    englishName: 'Chinese Pipa',
    category: 'folk',
    shortLabel: '琵琶',
    description: '大珠小珠落玉盘般的清脆弹挑颗粒感与梨木箱中高频共振',
    gmProgram: 105,
    defaultClef: 'treble',
    range: [45, 88],
    accentColor: '#f472b6',
    defaultStrings: [45, 50, 52, 57], // A2 D3 E3 A3
  },
  {
    id: 'yangqin',
    name: '扬琴',
    englishName: 'Chinese Yangqin',
    category: 'folk',
    shortLabel: '扬琴',
    description: '竹槌轻击多组钢弦的清亮脆响与跳跃金属泛音，国风伴奏流动织体',
    gmProgram: 15,
    defaultClef: 'grand',
    range: [48, 96],
    accentColor: '#f59e0b',
    defaultStrings: [55, 57, 60, 62, 64, 67, 69, 72, 74, 76, 79],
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
    id: 'xiao',
    name: '古风洞箫',
    englishName: 'Chinese Xiao',
    category: 'folk',
    shortLabel: '洞箫',
    description: '幽远深沉的竖吹竹管与丰富气声呼吸感，苍茫古意与禅意独白',
    gmProgram: 77,
    defaultClef: 'treble',
    range: [53, 86],
    accentColor: '#0d9488',
  },
  {
    id: 'suona',
    name: '唢呐',
    englishName: 'Chinese Suona',
    category: 'folk',
    shortLabel: '唢呐',
    description: '高亢嘹亮、极富穿透力的双簧铜碗共鸣与滑音气口，百鸟朝凤般气势',
    gmProgram: 111,
    defaultClef: 'treble',
    range: [55, 93],
    accentColor: '#dc2626',
  },
  {
    id: 'sheng',
    name: '民乐笙',
    englishName: 'Chinese Sheng',
    category: 'folk',
    shortLabel: '笙',
    description: '清亮温润的东方自由簧管和声，圆润通透兼具东方宫廷典雅质感',
    gmProgram: 109,
    defaultClef: 'treble',
    range: [55, 91],
    accentColor: '#10b981',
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
    id: 'matouqin',
    name: '马头琴',
    englishName: 'Morin Khuur (Matouqin)',
    category: 'folk',
    shortLabel: '马头琴',
    description: '浑厚苍凉的草原弓弦共振与宽幅深沉揉弦，辽阔叙事感极强',
    gmProgram: 43,
    defaultClef: 'bass',
    range: [43, 81],
    accentColor: '#92400e',
    defaultStrings: [46, 53], // Bb2 F3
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
  {
    id: 'kalimba',
    name: '卡林巴拇指琴',
    englishName: 'African Kalimba',
    category: 'folk',
    shortLabel: '卡林巴',
    description: '木箱共鸣与轻盈钢片拨动瞬态，治愈清新的世界民谣与短视频配乐神器',
    gmProgram: 108,
    defaultClef: 'treble',
    range: [55, 93],
    accentColor: '#14b8a6',
    defaultStrings: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 79, 81, 84],
  },
  {
    id: 'handpan',
    name: '空灵手碟',
    englishName: 'Steel Handpan',
    category: 'folk',
    shortLabel: '手碟',
    description: '钢壳基音+八度+十二度泛音共鸣与暖手轻拍瞬态，冥想与氛围神韵',
    gmProgram: 114,
    defaultClef: 'treble',
    range: [48, 84],
    accentColor: '#6366f1',
    defaultStrings: [50, 57, 58, 60, 62, 64, 65, 69, 72], // D Kurd 9-note scale
  },

  // ===== Electronic & Synth (11) =====
  {
    id: 'synth_lead',
    name: '模拟合成主音',
    englishName: 'Analog Synth Lead',
    category: 'electronic',
    shortLabel: '合成主音',
    description: '双失谐锯齿波加次八度方波与共振滤波包络，现代电子与流行亮点旋律',
    gmProgram: 80,
    defaultClef: 'treble',
    range: [36, 96],
    accentColor: '#22d3ee',
  },
  {
    id: 'synth_supersaw',
    name: '超级锯齿主音',
    englishName: 'Supersaw Lead',
    category: 'electronic',
    shortLabel: '超级锯齿',
    description: '五层失谐锯齿叠加低通扫频，厚实的 EDM 主旋律与 Future Bass 和弦',
    gmProgram: 81,
    defaultClef: 'treble',
    range: [36, 96],
    accentColor: '#22c55e',
  },
  {
    id: 'synth_pluck',
    name: '未来拨弦合成',
    englishName: 'Future Synth Pluck',
    category: 'electronic',
    shortLabel: '合成拨弦',
    description: '极速共振低通收束与清脆颗粒瞬态，EDM、Tropical House 与流行琶音首选',
    gmProgram: 82,
    defaultClef: 'treble',
    range: [42, 96],
    accentColor: '#10b981',
  },
  {
    id: 'synth_pad',
    name: '氛围合成铺底',
    englishName: 'Atmospheric Synth Pad',
    category: 'electronic',
    shortLabel: '氛围铺底',
    description: '三声部宽立体声柔缓铺底，营造空间感与饱满和声织体',
    gmProgram: 89,
    defaultClef: 'grand',
    range: [36, 91],
    accentColor: '#c084fc',
  },
  {
    id: 'synth_warm_pad',
    name: '暖光铺底',
    englishName: 'Warm Analog Pad',
    category: 'electronic',
    shortLabel: '暖光铺底',
    description: '慢起音三角波簇与缓慢呼吸的低通滤波，丝滑托底不抢主旋律',
    gmProgram: 88,
    defaultClef: 'grand',
    range: [36, 96],
    accentColor: '#fb923c',
  },
  {
    id: 'choir_pad',
    name: '空灵人声合唱',
    englishName: 'Ethereal Choir Aahs',
    category: 'electronic',
    shortLabel: '人声合唱',
    description: '多声部共振峰元音滤波（Ah/Oh），圣洁梦幻的人声氛围与史诗背景和声',
    gmProgram: 52,
    defaultClef: 'grand',
    range: [45, 88],
    accentColor: '#a855f7',
  },
  {
    id: 'synth_fm_bell',
    name: 'FM 水晶钟琴',
    englishName: 'DX7 FM Crystal Bell',
    category: 'electronic',
    shortLabel: 'FM 钟琴',
    description: '经典双算子调频合成非谐晶莹泛音，清澈带金属感的钟声与 80s 琶音',
    gmProgram: 98,
    defaultClef: 'treble',
    range: [48, 96],
    accentColor: '#38bdf8',
  },
  {
    id: 'synth_sub_bass',
    name: '次低音合成贝斯',
    englishName: 'Deep Sub Bass',
    category: 'electronic',
    shortLabel: '次低音',
    description: '纯净正弦基频加收紧方波谐波，浑厚下潜托住整首现代编曲低频',
    gmProgram: 38,
    defaultClef: 'bass',
    range: [24, 60],
    accentColor: '#7c3aed',
  },
  {
    id: 'synth_acid_bass',
    name: 'Acid 303 贝斯',
    englishName: 'TB-303 Acid Bass',
    category: 'electronic',
    shortLabel: '303 贝斯',
    description: '高共振低通扫频与模拟过载酸味低音，电子舞曲与赛博律动灵魂',
    gmProgram: 39,
    defaultClef: 'bass',
    range: [28, 64],
    accentColor: '#84cc16',
  },
  {
    id: 'chiptune_lead',
    name: '8-Bit 复古芯片',
    englishName: '8-Bit Chiptune Pulse',
    category: 'electronic',
    shortLabel: '8-Bit 芯片',
    description: '经典 25% 占空比脉冲波与极速复古包络，红白机游戏音乐与像素电音必备',
    gmProgram: 80,
    defaultClef: 'treble',
    range: [42, 98],
    accentColor: '#06b6d4',
  },
  {
    id: 'drum_808',
    name: 'TR-808 电子鼓组',
    englishName: 'TR-808 Drum Machine',
    category: 'electronic',
    shortLabel: '808 鼓机',
    description: '经典长尾 808 Sub 底鼓、电子拍手 Clap、脆军鼓、牛铃与金属电音镲片',
    gmProgram: 128,
    isPercussion: true,
    defaultClef: 'percussion',
    range: [35, 60],
    accentColor: '#ec4899',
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

export const DRUM_808_PADS: DrumPadSpec[] = [
  { midi: 36, name: '808 重底鼓 Sub', shortName: '808 Kick', keyHint: 'Z', color: '#ec4899' },
  { midi: 38, name: '808 军鼓 Snare', shortName: '808 Snr', keyHint: 'X', color: '#f43f5e' },
  { midi: 39, name: '电子拍手 Clap', shortName: 'Clap', keyHint: 'C', color: '#f59e0b' },
  { midi: 42, name: '电音闭镲 CHH', shortName: 'CHH', keyHint: 'V', color: '#eab308' },
  { midi: 46, name: '电音开镲 OHH', shortName: 'OHH', keyHint: 'B', color: '#22d3ee' },
  { midi: 45, name: '808 低通鼓 Tom', shortName: '808 Tom', keyHint: 'N', color: '#8b5cf6' },
  { midi: 56, name: '经典牛铃 Cowbell', shortName: 'Cowbell', keyHint: 'M', color: '#10b981' },
  { midi: 49, name: '电音吊镲 Cymbal', shortName: 'Cymbal', keyHint: ',', color: '#6366f1' },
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
  if (program === 6) return 'harpsichord';
  if (program <= 7) return 'electric_piano';
  if (program === 8 || program === 9 || program === 10) return 'music_box';
  if (program === 11) return 'vibraphone';
  if (program === 12 || program === 13) return 'marimba';
  if (program === 14) return 'bianzhong';
  if (program === 15) return 'yangqin';
  if (program >= 16 && program <= 18) return 'hammond_organ';
  if (program === 19 || program === 20) return 'pipe_organ';
  if (program >= 21 && program <= 23) return 'accordion';
  if (program === 24) return 'nylon_guitar';
  if (program === 25) return 'acoustic_guitar';
  if (program >= 26 && program <= 28) return 'electric_guitar';
  if (program >= 29 && program <= 31) return 'overdrive_guitar';
  if (program === 32) return 'upright_bass';
  if (program >= 33 && program <= 37) return 'electric_bass';
  if (program === 38) return 'synth_sub_bass';
  if (program === 39) return 'synth_acid_bass';
  if (program === 40 || program === 41) return 'violin';
  if (program === 42) return 'cello';
  if (program === 43) return 'matouqin';
  if (program === 46) return 'harp';
  if (program === 47) return 'timpani';
  if (program >= 48 && program <= 51) return 'string_ensemble';
  if (program >= 52 && program <= 55) return 'choir_pad';
  if (program >= 56 && program <= 59) return 'trumpet';
  if (program >= 60 && program <= 63) return 'french_horn';
  if (program >= 64 && program <= 67) return 'alto_sax';
  if (program >= 68 && program <= 70) return 'oboe';
  if (program === 71) return 'clarinet';
  if (program === 72) return 'dizi';
  if (program === 77) return 'xiao';
  if (program <= 79) return 'flute';
  if (program === 80) return 'synth_lead';
  if (program === 81) return 'synth_supersaw';
  if (program === 82) return 'synth_pluck';
  if (program <= 87) return 'synth_lead';
  if (program === 88) return 'synth_warm_pad';
  if (program <= 95) return 'synth_pad';
  if (program >= 96 && program <= 103) return 'synth_fm_bell';
  if (program === 105) return 'pipa';
  if (program === 107) return 'guzheng';
  if (program === 108) return 'kalimba';
  if (program === 109) return 'sheng';
  if (program === 110) return 'erhu';
  if (program === 111) return 'suona';
  if (program === 114) return 'handpan';
  if (program >= 112 && program <= 119) return 'tanggu';
  return 'grand_piano';
}

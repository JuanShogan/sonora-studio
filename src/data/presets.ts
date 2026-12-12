import { NoteEvent, ScoreProject } from '../types/music';
import { buildEpicSuonaWarDrumsReplica } from './epicReplicaPreset';

type RawNote = [midi: number, startBeat: number, durationBeats: number, velocity?: number];

function mkNotes(prefix: string, list: RawNote[]): NoteEvent[] {
  return list.map(([midi, startBeat, durationBeats, velocity = 0.8], idx) => ({
    id: `${prefix}_${idx}`,
    midi,
    startBeat,
    durationBeats,
    velocity,
  }));
}

function buildFolkQinghua(): ScoreProject {
  // D major pentatonic: D(62) E(64) F#(66) A(69) B(71) D5(74) E5(76) F#5(78) A5(81)
  // 8 measures of 4/4 (32 beats)
  const dizi: RawNote[] = [
    // Bar 1-2
    [74, 0, 1, 0.85], [76, 1, 0.5, 0.78], [78, 1.5, 0.5, 0.82], [81, 2, 1.5, 0.9], [78, 3.5, 0.5, 0.76],
    [76, 4, 1, 0.84], [74, 5, 1, 0.82], [71, 6, 2, 0.78],
    // Bar 3-4
    [69, 8, 1, 0.82], [71, 9, 0.5, 0.78], [74, 9.5, 0.5, 0.84], [76, 10, 1.5, 0.88], [74, 11.5, 0.5, 0.76],
    [71, 12, 1, 0.8], [69, 13, 1, 0.78], [66, 14, 2, 0.75],
    // Bar 5-6
    [74, 16, 0.5, 0.86], [76, 16.5, 0.5, 0.84], [78, 17, 1, 0.9], [81, 18, 1, 0.92], [83, 19, 1, 0.88],
    [81, 20, 1.5, 0.9], [78, 21.5, 0.5, 0.82], [76, 22, 2, 0.84],
    // Bar 7-8
    [74, 24, 1, 0.86], [71, 25, 0.5, 0.8], [74, 25.5, 0.5, 0.84], [76, 26, 1, 0.86], [74, 27, 1, 0.82],
    [71, 28, 1, 0.78], [69, 29, 1, 0.76], [74, 30, 2, 0.88],
  ];

  // Flowing Guzheng arpeggios (D - Bm - G - A progression, pentatonic shimmer)
  const guzhengChords: number[][] = [
    [50, 57, 62, 66, 69, 66, 62, 57], // Bar 1 D
    [47, 54, 59, 62, 66, 62, 59, 54], // Bar 2 Bm
    [43, 50, 55, 59, 62, 59, 55, 50], // Bar 3 G
    [45, 52, 57, 61, 64, 61, 57, 52], // Bar 4 A
    [50, 57, 62, 66, 74, 69, 66, 62], // Bar 5 D
    [47, 54, 59, 62, 71, 66, 62, 59], // Bar 6 Bm
    [43, 50, 55, 59, 67, 62, 59, 55], // Bar 7 G
    [45, 52, 57, 64, 69, 74, 69, 62], // Bar 8 A -> D resolve
  ];
  const guzheng: RawNote[] = [];
  guzhengChords.forEach((barNotes, barIdx) => {
    barNotes.forEach((midi, step) => {
      guzheng.push([midi, barIdx * 4 + step * 0.5, 0.9, step === 0 ? 0.82 : 0.65]);
    });
  });

  // Pipa crisp counter-rhythm
  const pipa: RawNote[] = [];
  const pipaRoots = [62, 59, 55, 57, 62, 59, 55, 57];
  const pipaFifths = [69, 66, 62, 64, 69, 66, 62, 69];
  pipaRoots.forEach((r, bar) => {
    const f = pipaFifths[bar];
    const base = bar * 4;
    pipa.push(
      [r, base + 0, 0.5, 0.72],
      [f, base + 0.5, 0.5, 0.66],
      [r + 12, base + 1.5, 0.5, 0.7],
      [f, base + 2.0, 0.5, 0.68],
      [r, base + 2.5, 0.25, 0.6],
      [f, base + 2.75, 0.25, 0.62],
      [r + 12, base + 3.0, 0.75, 0.74]
    );
  });

  // Erhu expressive lower counter-voice
  const erhu: RawNote[] = [
    [66, 0, 4, 0.62],
    [62, 4, 4, 0.62],
    [59, 8, 4, 0.6],
    [61, 12, 4, 0.62],
    [66, 16, 2, 0.65], [69, 18, 2, 0.68],
    [71, 20, 4, 0.66],
    [67, 24, 2, 0.64], [66, 26, 2, 0.64],
    [64, 28, 2, 0.62], [62, 30, 2, 0.7],
  ];

  // Chinese Tanggu percussion
  const tanggu: RawNote[] = [];
  for (let bar = 0; bar < 8; bar++) {
    const b = bar * 4;
    tanggu.push(
      [36, b + 0, 0.5, 0.85], // 大堂鼓
      [42, b + 1, 0.25, 0.55], // 木鱼
      [38, b + 2, 0.5, 0.72], // 鼓边
      [42, b + 2.5, 0.25, 0.5],
      [42, b + 3, 0.25, 0.58],
      [46, b + 3.5, 0.4, 0.48] // 碰铃
    );
    if (bar === 0 || bar === 4) {
      tanggu.push([49, b, 1.5, 0.55]); // 大锣点缀
    }
  }

  return {
    id: 'preset-folk-qinghua',
    title: '青花韵 · 竹林古筝合奏',
    subtitle: '国风五声音阶五重奏（竹笛 / 古筝 / 琵琶 / 二胡 / 堂鼓）',
    bpm: 86,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 2, mode: 'major' },
    tracks: [
      { id: 't_dizi', name: '江南竹笛 · 主旋律', instrument: 'dizi', color: '#111111', volume: 0.84, pan: -0.1, muted: false, solo: false, transpose: 0, notes: mkNotes('dz', dizi) },
      { id: 't_guzheng', name: '古筝 · 流水琶音', instrument: 'guzheng', color: '#16a34a', volume: 0.82, pan: 0.22, muted: false, solo: false, transpose: 0, notes: mkNotes('gz', guzheng) },
      { id: 't_pipa', name: '琵琶 · 弹挑韵律', instrument: 'pipa', color: '#3f3f46', volume: 0.7, pan: -0.25, muted: false, solo: false, transpose: 0, notes: mkNotes('pp', pipa) },
      { id: 't_erhu', name: '二胡 · 弦乐和声', instrument: 'erhu', color: '#0f766e', volume: 0.62, pan: 0.12, muted: false, solo: false, transpose: 0, notes: mkNotes('eh', erhu) },
      { id: 't_tanggu', name: '堂鼓与木鱼打击', instrument: 'tanggu', color: '#71717a', volume: 0.66, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('tg', tanggu) },
    ],
  };
}

function buildClassicalCanon(): ScoreProject {
  // Pachelbel's Canon in D (8 bars = 32 beats, 2 chords per bar for lively pace -> 2 cycles of the 8-chord progression)
  // Chord roots: D(50) A(45) B(47) F#(42) G(43) D(38) G(43) A(45)
  const prog: { bass: number; triad: number[] }[] = [
    { bass: 50, triad: [62, 66, 69] }, // D
    { bass: 45, triad: [61, 64, 69] }, // A
    { bass: 47, triad: [59, 62, 66] }, // Bm
    { bass: 42, triad: [57, 61, 66] }, // F#m
    { bass: 43, triad: [59, 62, 67] }, // G
    { bass: 38, triad: [57, 62, 66] }, // D
    { bass: 43, triad: [59, 62, 67] }, // G
    { bass: 45, triad: [61, 64, 69] }, // A
  ];

  // Violin classic canon melody (cycle 1 half notes, cycle 2 8th-note flowing melody)
  const violin: RawNote[] = [
    // Bars 1-4 (beats 0..16): timeless lyric theme
    [78, 0, 2, 0.85], [76, 2, 2, 0.82],
    [74, 4, 2, 0.82], [73, 6, 2, 0.8],
    [71, 8, 2, 0.8], [69, 10, 2, 0.78],
    [71, 12, 2, 0.82], [73, 14, 2, 0.84],
    // Bars 5-8 (beats 16..32): iconic flowing 8th-note variation
    [74, 16, 0.5, 0.86], [73, 16.5, 0.5, 0.8], [74, 17, 0.5, 0.85], [62, 17.5, 0.5, 0.74],
    [61, 18, 0.5, 0.78], [69, 18.5, 0.5, 0.82], [64, 19, 0.5, 0.78], [66, 19.5, 0.5, 0.8],
    [62, 20, 0.5, 0.82], [74, 20.5, 0.5, 0.88], [73, 21, 0.5, 0.84], [71, 21.5, 0.5, 0.82],
    [73, 22, 0.5, 0.84], [78, 22.5, 0.5, 0.88], [81, 23, 0.5, 0.9], [83, 23.5, 0.5, 0.88],
    [79, 24, 0.5, 0.86], [78, 24.5, 0.5, 0.82], [76, 25, 0.5, 0.84], [79, 25.5, 0.5, 0.86],
    [78, 26, 0.5, 0.84], [76, 26.5, 0.5, 0.82], [74, 27, 0.5, 0.84], [73, 27.5, 0.5, 0.8],
    [71, 28, 0.5, 0.84], [74, 28.5, 0.5, 0.86], [71, 29, 0.5, 0.82], [74, 29.5, 0.5, 0.84],
    [76, 30, 0.5, 0.86], [73, 30.5, 0.5, 0.84], [76, 31, 1, 0.9],
  ];

  const piano: RawNote[] = [];
  const cello: RawNote[] = [];
  const harp: RawNote[] = [];

  for (let cycle = 0; cycle < 2; cycle++) {
    prog.forEach((step, idx) => {
      const start = cycle * 16 + idx * 2;
      cello.push([step.bass, start, 1.9, 0.78]);
      // Piano broken chords
      piano.push(
        [step.bass, start, 1.8, 0.7],
        [step.triad[0], start, 0.9, 0.66],
        [step.triad[1], start + 0.5, 0.9, 0.64],
        [step.triad[2], start + 1.0, 0.9, 0.7],
        [step.triad[1], start + 1.5, 0.48, 0.62]
      );
      // Harp delicate shimmering 8ths
      harp.push(
        [step.triad[0] + 12, start + 0.25, 0.75, 0.56],
        [step.triad[1] + 12, start + 0.75, 0.75, 0.58],
        [step.triad[2] + 12, start + 1.25, 0.75, 0.62]
      );
    });
  }

  return {
    id: 'preset-classical-canon',
    title: 'D 大调卡农 · 室内乐变奏',
    subtitle: '古典管弦四重奏（小提琴 / 音乐会三角钢琴 / 大提琴 / 竖琴）',
    bpm: 84,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 2, mode: 'major' },
    tracks: [
      { id: 'c_violin', name: '小提琴 · 首席旋律', instrument: 'violin', color: '#111111', volume: 0.82, pan: -0.18, muted: false, solo: false, transpose: 0, notes: mkNotes('vl', violin) },
      { id: 'c_piano', name: '音乐会三角钢琴', instrument: 'grand_piano', color: '#16a34a', volume: 0.84, pan: 0.05, muted: false, solo: false, transpose: 0, notes: mkNotes('gp', piano) },
      { id: 'c_cello', name: '大提琴 · 低音持续', instrument: 'cello', color: '#3f3f46', volume: 0.78, pan: 0.22, muted: false, solo: false, transpose: 0, notes: mkNotes('cl', cello) },
      { id: 'c_harp', name: '竖琴 · 晶莹琶音', instrument: 'harp', color: '#0f766e', volume: 0.66, pan: -0.25, muted: false, solo: false, transpose: 0, notes: mkNotes('hp', harp) },
    ],
  };
}

function buildModernSunnyBand(): ScoreProject {
  // Upbeat C major pop progression: C - G - Am - F (2 cycles = 8 bars = 32 beats)
  const lead: RawNote[] = [
    // Bar 1 (C)
    [72, 0, 0.5, 0.86], [76, 0.5, 0.5, 0.84], [79, 1, 1, 0.9], [76, 2, 0.5, 0.82], [74, 2.5, 0.5, 0.8], [72, 3, 1, 0.85],
    // Bar 2 (G)
    [74, 4, 0.5, 0.85], [76, 4.5, 0.5, 0.84], [79, 5, 1.5, 0.9], [74, 6.5, 0.5, 0.8], [71, 7, 1, 0.82],
    // Bar 3 (Am)
    [72, 8, 0.5, 0.86], [76, 8.5, 0.5, 0.84], [81, 9, 1, 0.92], [79, 10, 0.5, 0.86], [76, 10.5, 0.5, 0.82], [72, 11, 1, 0.84],
    // Bar 4 (F -> G)
    [74, 12, 1, 0.86], [76, 13, 0.5, 0.84], [74, 13.5, 0.5, 0.82], [72, 14, 1, 0.84], [74, 15, 1, 0.86],
    // Bar 5 (C)
    [76, 16, 0.5, 0.88], [79, 16.5, 0.5, 0.86], [84, 17, 1.5, 0.94], [83, 18.5, 0.5, 0.86], [79, 19, 1, 0.88],
    // Bar 6 (G)
    [79, 20, 0.5, 0.88], [81, 20.5, 0.5, 0.86], [79, 21, 1, 0.9], [76, 22, 1, 0.84], [74, 23, 1, 0.84],
    // Bar 7 (Am)
    [72, 24, 0.5, 0.86], [74, 24.5, 0.5, 0.84], [76, 25, 1, 0.88], [79, 26, 1, 0.9], [76, 27, 1, 0.86],
    // Bar 8 (F -> G -> C)
    [77, 28, 1, 0.88], [76, 29, 0.5, 0.85], [74, 29.5, 0.5, 0.84], [72, 30, 2, 0.92],
  ];

  const chords = [
    { root: 36, notes: [60, 64, 67, 71] }, // Cmaj7
    { root: 43, notes: [59, 62, 67, 71] }, // G
    { root: 45, notes: [57, 60, 64, 67] }, // Am7
    { root: 41, notes: [57, 60, 65, 69] }, // Fmaj7
  ];

  const epiano: RawNote[] = [];
  const guitar: RawNote[] = [];
  const bass: RawNote[] = [];
  const drums: RawNote[] = [];

  for (let bar = 0; bar < 8; bar++) {
    const ch = chords[bar % 4];
    const b = bar * 4;

    // Electric piano warm syncopated chords
    for (const n of ch.notes) {
      epiano.push([n, b + 0, 1.75, 0.64], [n, b + 2.5, 1.4, 0.6]);
    }

    // Acoustic guitar bright picking/strum
    guitar.push(
      [ch.notes[0] - 12, b + 0, 0.75, 0.7],
      [ch.notes[1], b + 0.5, 0.75, 0.65],
      [ch.notes[2], b + 1.0, 0.75, 0.68],
      [ch.notes[3], b + 1.5, 0.5, 0.64],
      [ch.notes[1], b + 2.0, 0.75, 0.68],
      [ch.notes[2], b + 2.5, 0.75, 0.65],
      [ch.notes[3], b + 3.0, 0.5, 0.7],
      [ch.notes[2], b + 3.5, 0.5, 0.62]
    );

    // Groovy pop electric bass
    bass.push(
      [ch.root, b + 0, 0.8, 0.88],
      [ch.root, b + 1.5, 0.45, 0.78],
      [ch.root + 7, b + 2.0, 0.75, 0.82],
      [ch.root + 12, b + 3.0, 0.45, 0.76],
      [ch.root + 7, b + 3.5, 0.45, 0.75]
    );

    // Pop/Rock Drum Kit groove
    for (let step = 0; step < 8; step++) {
      drums.push([42, b + step * 0.5, 0.25, step % 2 === 0 ? 0.65 : 0.45]); // 8th Closed HH
    }
    drums.push(
      [36, b + 0, 0.5, 0.92], // Kick
      [38, b + 1, 0.5, 0.86], // Snare
      [36, b + 2, 0.5, 0.88], // Kick
      [36, b + 2.5, 0.4, 0.75], // Kick syncopation
      [38, b + 3, 0.5, 0.88] // Snare
    );
    if (bar === 0 || bar === 4) {
      drums.push([49, b, 1.2, 0.68]); // Crash
    }
    if (bar === 3 || bar === 7) {
      drums.push([48, b + 3.5, 0.25, 0.75], [45, b + 3.75, 0.25, 0.78]); // Tom fill
    }
  }

  return {
    id: 'preset-modern-sunny',
    title: '晴空漫步 · 现代流行乐队',
    subtitle: '五轨现代乐队编曲（合成主音 / 电钢 / 木吉他 / 电贝斯 / 爵士鼓）',
    bpm: 114,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 0, mode: 'major' },
    tracks: [
      { id: 'm_lead', name: '模拟合成主音', instrument: 'synth_lead', color: '#111111', volume: 0.74, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('sl', lead) },
      { id: 'm_ep', name: '电钢琴 Rhodes', instrument: 'electric_piano', color: '#16a34a', volume: 0.78, pan: -0.22, muted: false, solo: false, transpose: 0, notes: mkNotes('ep', epiano) },
      { id: 'm_gt', name: '原声木吉他', instrument: 'acoustic_guitar', color: '#3f3f46', volume: 0.76, pan: 0.25, muted: false, solo: false, transpose: 0, notes: mkNotes('ag', guitar) },
      { id: 'm_bs', name: '电贝斯', instrument: 'electric_bass', color: '#0f766e', volume: 0.86, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('eb', bass) },
      { id: 'm_dr', name: '爵士鼓组', instrument: 'drum_kit', color: '#71717a', volume: 0.8, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('dr', drums) },
    ],
  };
}

function buildStarlightChimes(): ScoreProject {
  // Am pentatonic / ambient cinematic crossover (4 bars x 2 = 16 beats -> 24 beats 6 bars)
  const bianzhong: RawNote[] = [
    [69, 0, 2, 0.82], [72, 2, 2, 0.78],
    [76, 4, 2, 0.85], [74, 6, 2, 0.76],
    [72, 8, 2, 0.8], [67, 10, 2, 0.75],
    [69, 12, 4, 0.86],
    [76, 16, 2, 0.85], [79, 18, 2, 0.88],
    [81, 20, 4, 0.9],
  ];

  const flute: RawNote[] = [
    [76, 1, 1.5, 0.78], [79, 2.5, 1.5, 0.82],
    [81, 4, 2, 0.86], [79, 6, 1, 0.78], [76, 7, 1, 0.76],
    [74, 8, 1.5, 0.8], [72, 9.5, 0.5, 0.74], [74, 10, 2, 0.78],
    [72, 12, 1, 0.76], [76, 13, 3, 0.84],
    [79, 16, 1.5, 0.84], [81, 17.5, 0.5, 0.82], [84, 18, 2, 0.88],
    [81, 20, 4, 0.85],
  ];

  const pad: RawNote[] = [
    // Am - F - G - Am - C - Am
    [57, 0, 4, 0.55], [60, 0, 4, 0.55], [64, 0, 4, 0.55],
    [53, 4, 4, 0.55], [57, 4, 4, 0.55], [60, 4, 4, 0.55],
    [55, 8, 4, 0.55], [59, 8, 4, 0.55], [62, 8, 4, 0.55],
    [57, 12, 4, 0.58], [60, 12, 4, 0.58], [64, 12, 4, 0.58],
    [60, 16, 4, 0.58], [64, 16, 4, 0.58], [67, 16, 4, 0.58],
    [57, 20, 4, 0.6], [60, 20, 4, 0.6], [64, 20, 4, 0.6],
  ];

  const cello: RawNote[] = [
    [45, 0, 4, 0.76],
    [41, 4, 4, 0.76],
    [43, 8, 4, 0.76],
    [45, 12, 4, 0.8],
    [48, 16, 4, 0.8],
    [45, 20, 4, 0.82],
  ];

  return {
    id: 'preset-starlight-chimes',
    title: '星夜编钟 · 东西方跨界协奏',
    subtitle: '曾侯乙编钟与交响长笛、氛围铺底、大提琴的空间对话',
    bpm: 76,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 9, mode: 'minor' },
    tracks: [
      { id: 's_bz', name: '曾侯乙编钟', instrument: 'bianzhong', color: '#eab308', volume: 0.8, pan: -0.15, muted: false, solo: false, transpose: 0, notes: mkNotes('bz', bianzhong) },
      { id: 's_fl', name: '交响长笛', instrument: 'flute', color: '#38bdf8', volume: 0.82, pan: 0.15, muted: false, solo: false, transpose: 0, notes: mkNotes('fl', flute) },
      { id: 's_pd', name: '氛围合成铺底', instrument: 'synth_pad', color: '#c084fc', volume: 0.64, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('pd', pad) },
      { id: 's_cl', name: '大提琴低音', instrument: 'cello', color: '#d97706', volume: 0.78, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('sc', cello) },
    ],
  };
}

function buildTwinkleDemo(): ScoreProject {
  const melody: RawNote[] = [
    [60, 0, 1, 0.85], [60, 1, 1, 0.82], [67, 2, 1, 0.88], [67, 3, 1, 0.84],
    [69, 4, 1, 0.88], [69, 5, 1, 0.84], [67, 6, 2, 0.86],
    [65, 8, 1, 0.84], [65, 9, 1, 0.8], [64, 10, 1, 0.84], [64, 11, 1, 0.8],
    [62, 12, 1, 0.82], [62, 13, 1, 0.8], [60, 14, 2, 0.88],
  ];
  const chords: RawNote[] = [
    [48, 0, 2, 0.7], [52, 0, 2, 0.65], [55, 0, 2, 0.65],
    [48, 2, 2, 0.7], [52, 2, 2, 0.65], [55, 2, 2, 0.65],
    [41, 4, 2, 0.7], [48, 4, 2, 0.65], [57, 4, 2, 0.65],
    [48, 6, 2, 0.7], [52, 6, 2, 0.65], [55, 6, 2, 0.65],
    [41, 8, 2, 0.7], [48, 8, 2, 0.65], [53, 8, 2, 0.65],
    [48, 10, 2, 0.7], [52, 10, 2, 0.65], [55, 10, 2, 0.65],
    [43, 12, 2, 0.7], [50, 12, 2, 0.65], [55, 12, 2, 0.65],
    [48, 14, 2, 0.75], [52, 14, 2, 0.7], [55, 14, 2, 0.7],
  ];
  return {
    id: 'preset-twinkle-lab',
    title: '小星星 · 简谱与五线谱试音工坊',
    subtitle: 'C 大调极简双轨，适合快速切换 19 种乐器音色与对照读谱',
    bpm: 108,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 0, mode: 'major' },
    tracks: [
      { id: 'tw_mel', name: '主旋律（可一键换乐器）', instrument: 'grand_piano', color: '#f59e0b', volume: 0.88, pan: 0, muted: false, solo: false, transpose: 0, notes: mkNotes('tm', melody) },
      { id: 'tw_acc', name: '伴奏和弦', instrument: 'acoustic_guitar', color: '#38bdf8', volume: 0.72, pan: 0.15, muted: false, solo: false, transpose: 0, notes: mkNotes('ta', chords) },
    ],
  };
}

export const PRESET_SCORES: ScoreProject[] = [
  buildEpicSuonaWarDrumsReplica(),
  buildFolkQinghua(),
  buildClassicalCanon(),
  buildModernSunnyBand(),
  buildStarlightChimes(),
  buildTwinkleDemo(),
];

export function cloneProject(project: ScoreProject): ScoreProject {
  return JSON.parse(JSON.stringify(project)) as ScoreProject;
}

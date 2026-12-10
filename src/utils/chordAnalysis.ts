import { INSTRUMENT_MAP } from '../data/instruments';
import { ScoreProject, Track } from '../types/music';
import { NOTE_NAMES_FLAT, NOTE_NAMES_SHARP } from './musicTheory';

/**
 * 和弦识别与和弦进行分析（纯函数，无 DOM / 无音频依赖）。
 *
 * 用途：从乐谱音高集合里识别三和弦 / 七和弦 / 挂留 / 加音等常见和弦，
 * 再按节拍窗口汇总成交替的和弦段（ChordSegment），供各视图渲染和弦条。
 */

export type ChordQuality =
  | 'maj'
  | 'min'
  | 'dim'
  | 'aug'
  | 'sus2'
  | 'sus4'
  | '5'
  | '6'
  | 'm6'
  | 'maj7'
  | 'min7'
  | 'dom7'
  | 'm7b5'
  | 'dim7'
  | 'add9'
  | 'min9'
  | 'maj9'
  | 'dom9';

export interface ChordTemplate {
  quality: ChordQuality;
  /** 相对根音的半音音级集合 */
  intervals: number[];
  /** 和弦后缀写法 */
  symbol: string;
}

/** 模板按「特征音更多者优先」排列；同分时靠前模板胜出。 */
export const CHORD_TEMPLATES: ChordTemplate[] = [
  { quality: 'maj7', intervals: [0, 4, 7, 11], symbol: 'maj7' },
  { quality: 'min7', intervals: [0, 3, 7, 10], symbol: 'm7' },
  { quality: 'dom7', intervals: [0, 4, 7, 10], symbol: '7' },
  { quality: 'm7b5', intervals: [0, 3, 6, 10], symbol: 'm7b5' },
  { quality: 'dim7', intervals: [0, 3, 6, 9], symbol: 'dim7' },
  { quality: 'maj9', intervals: [0, 4, 7, 11, 2], symbol: 'maj9' },
  { quality: 'min9', intervals: [0, 3, 7, 10, 2], symbol: 'm9' },
  { quality: 'dom9', intervals: [0, 4, 7, 10, 2], symbol: '9' },
  { quality: '6', intervals: [0, 4, 7, 9], symbol: '6' },
  { quality: 'm6', intervals: [0, 3, 7, 9], symbol: 'm6' },
  { quality: 'add9', intervals: [0, 4, 7, 2], symbol: 'add9' },
  { quality: 'maj', intervals: [0, 4, 7], symbol: '' },
  { quality: 'min', intervals: [0, 3, 7], symbol: 'm' },
  { quality: 'dim', intervals: [0, 3, 6], symbol: 'dim' },
  { quality: 'aug', intervals: [0, 4, 8], symbol: 'aug' },
  { quality: 'sus4', intervals: [0, 5, 7], symbol: 'sus4' },
  { quality: 'sus2', intervals: [0, 2, 7], symbol: 'sus2' },
  { quality: '5', intervals: [0, 7], symbol: '5' },
];

const QUALITY_SYMBOL: Record<ChordQuality, string> = CHORD_TEMPLATES.reduce(
  (acc, tpl) => {
    acc[tpl.quality] = tpl.symbol;
    return acc;
  },
  {} as Record<ChordQuality, string>
);

export interface ChordMatch {
  root: number; // 0=C .. 11=B
  quality: ChordQuality;
  label: string;
  score: number;
  matched: number;
  missing: number;
  extras: number;
  bassPc: number | null;
}

export interface IdentifyChordOptions {
  /** 低音音级；决定原位加权与转位斜杠写法 */
  bassPc?: number | null;
  /** 低于该分数不返回结果，默认 0.62 */
  minScore?: number;
  /** 黑键是否写成降号，默认 true（更贴近中文流行谱写法） */
  preferFlats?: boolean;
}

function toPitchClasses(input: readonly number[] | ReadonlySet<number>): number[] {
  const seen = new Set<number>();
  for (const raw of input as Iterable<number>) {
    const pc = ((Math.round(Number(raw)) % 12) + 12) % 12;
    if (Number.isFinite(pc)) seen.add(pc);
  }
  return [...seen].sort((a, b) => a - b);
}

export function pitchClassToName(pc: number, preferFlats = true): string {
  const idx = ((Math.round(pc) % 12) + 12) % 12;
  return (preferFlats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[idx];
}

/** 和弦标签：Cmaj7 / Am7 / F / G/B */
export function chordLabel(
  root: number,
  quality: ChordQuality,
  bassPc: number | null = null,
  preferFlats = true
): string {
  const base = `${pitchClassToName(root, preferFlats)}${QUALITY_SYMBOL[quality] ?? ''}`;
  if (bassPc == null) return base;
  const bass = ((Math.round(bassPc) % 12) + 12) % 12;
  if (bass === ((root % 12) + 12) % 12) return base;
  const tones = (CHORD_TEMPLATES.find((t) => t.quality === quality)?.intervals ?? [0, 4, 7]).map(
    (i) => (root + i) % 12
  );
  if (!tones.includes(bass)) return base;
  return `${base}/${pitchClassToName(bass, preferFlats)}`;
}

/**
 * 识别一个和弦。
 *
 * 打分：音级覆盖率 − 多余音惩罚 − 缺音惩罚 + 低音加成；
 * 因此 {0,4,7,10} 会判成 C7 而不是「C 加一个不协和音」。
 */
export function identifyChord(
  pitchClasses: readonly number[] | ReadonlySet<number>,
  options: IdentifyChordOptions = {}
): ChordMatch | null {
  const pcs = toPitchClasses(pitchClasses);
  if (pcs.length < 2) return null; // 单音 / 空集不判和弦

  const bassPc = options.bassPc == null ? null : ((Math.round(options.bassPc) % 12) + 12) % 12;
  const minScore = options.minScore ?? 0.62;
  const preferFlats = options.preferFlats ?? true;

  let best: ChordMatch | null = null;

  for (const tpl of CHORD_TEMPLATES) {
    for (let root = 0; root < 12; root += 1) {
      const tones = tpl.intervals.map((i) => (root + i) % 12);
      const matched = tones.filter((t) => pcs.includes(t)).length;
      if (matched < 2) continue;
      // 七和弦以上至少要命中 3 个音，避免把三和弦误判成七和弦
      if (tones.length > 3 && matched < 3) continue;

      const missing = tones.length - matched;
      const extras = pcs.filter((p) => !tones.includes(p)).length;

      let score = matched / tones.length;
      score -= 0.22 * extras;
      score -= 0.1 * missing;
      if (!pcs.includes(root)) score -= 0.12;
      if (bassPc != null) {
        if (bassPc === root) score += 0.08;
        else if (tones.includes(bassPc)) score += 0.02;
        else score -= 0.05;
      }

      if (
        !best ||
        score > best.score + 1e-9 ||
        // 同分时：命中音更多者胜，其次模板更早（特征音更明确）
        (Math.abs(score - best.score) <= 1e-9 && matched > best.matched)
      ) {
        best = {
          root,
          quality: tpl.quality,
          label: chordLabel(root, tpl.quality, bassPc, preferFlats),
          score,
          matched,
          missing,
          extras,
          bassPc,
        };
      }
    }
  }

  if (!best || best.score < minScore) return null;
  return best;
}

export interface ChordSegment {
  startBeat: number;
  beats: number;
  /** null 表示该窗口内没有可识别和弦（休止 / 单音） */
  label: string | null;
  root: number | null;
  quality: ChordQuality | null;
  confidence: number;
  midis: number[];
}

export interface ChordAnalysisOptions {
  /** 每小节拍数，默认取拍号分子 */
  beatsPerMeasure?: number;
  /** 一个和弦窗口的拍数，默认与 beatsPerMeasure 相同 */
  beatsPerChord?: number;
  /** 分析总拍数，默认为工程实际长度 */
  totalBeats?: number;
  /** 是否把打击乐轨计入音高（默认排除） */
  includePercussion?: boolean;
  preferFlats?: boolean;
  minScore?: number;
}

function isPercussionTrack(track: Track): boolean {
  return Boolean(INSTRUMENT_MAP[track.instrument]?.isPercussion);
}

function projectLength(tracks: Track[], fallback: number): number {
  let maxEnd = 0;
  for (const t of tracks) {
    for (const n of t.notes) {
      maxEnd = Math.max(maxEnd, n.startBeat + n.durationBeats);
    }
  }
  return maxEnd > 0 ? maxEnd : fallback;
}

/**
 * 按窗口汇总所有轨道的音高，输出交替合并后的和弦段。
 * 窗口内音高按「重叠时长占比」加权，长音（如贝斯）权重更高。
 */
export function analyzeChords(
  tracks: Track[],
  options: ChordAnalysisOptions = {}
): ChordSegment[] {
  const beatsPerMeasure = options.beatsPerMeasure ?? 4;
  const window = options.beatsPerChord ?? beatsPerMeasure;
  if (!(window > 0)) return [];

  const usable = options.includePercussion ? tracks : tracks.filter((t) => !isPercussionTrack(t));
  const totalBeats = options.totalBeats ?? projectLength(usable, beatsPerMeasure * 4);
  const windows = Math.max(1, Math.ceil(totalBeats / window));

  const segments: ChordSegment[] = [];

  for (let i = 0; i < windows; i += 1) {
    const start = i * window;
    const end = Math.min(start + window, Math.max(totalBeats, start + window));
    const weights = new Array<number>(12).fill(0);
    let lowestMidi = Number.POSITIVE_INFINITY;
    const heard = new Set<number>();

    for (const track of usable) {
      for (const note of track.notes) {
        const noteEnd = note.startBeat + note.durationBeats;
        const overlap = Math.min(noteEnd, end) - Math.max(note.startBeat, start);
        if (overlap <= 0) continue;
        const pc = ((Math.round(note.midi) % 12) + 12) % 12;
        weights[pc] += Math.min(1, overlap / Math.max(note.durationBeats, 1e-6));
        heard.add(Math.round(note.midi));
        // 低音取「在该窗口内有重叠的最低音」，更接近实际听感
        if (note.startBeat <= start + 1e-6 || note.startBeat < end) {
          lowestMidi = Math.min(lowestMidi, note.midi);
        }
      }
    }

    const maxWeight = Math.max(...weights);
    const pcs: number[] = [];
    if (maxWeight > 0) {
      weights.forEach((w, pc) => {
        if (w > 0 && w >= maxWeight * 0.18) pcs.push(pc);
      });
    }

    const bassPc = Number.isFinite(lowestMidi)
      ? ((Math.round(lowestMidi) % 12) + 12) % 12
      : null;

    const match = pcs.length >= 2
      ? identifyChord(pcs, {
          bassPc,
          minScore: options.minScore,
          preferFlats: options.preferFlats ?? true,
        })
      : null;

    const next: ChordSegment = {
      startBeat: start,
      beats: window,
      label: match ? match.label : null,
      root: match ? match.root : null,
      quality: match ? match.quality : null,
      confidence: match ? Math.max(0, Math.min(1, match.score)) : 0,
      midis: [...heard].sort((a, b) => a - b),
    };

    // 相同和弦的相邻窗口合并，避免每拍一个重复标签
    const prev = segments[segments.length - 1];
    if (prev && prev.label === next.label && Math.abs(prev.startBeat + prev.beats - next.startBeat) < 1e-6) {
      prev.beats += next.beats;
      prev.confidence = Math.max(prev.confidence, next.confidence);
      continue;
    }
    segments.push(next);
  }

  return segments;
}

export function analyzeProjectChords(
  project: ScoreProject,
  options: ChordAnalysisOptions = {}
): ChordSegment[] {
  const beatsPerMeasure = options.beatsPerMeasure ?? (project.timeSignature?.numerator || 4);
  return analyzeChords(project.tracks, { ...options, beatsPerMeasure });
}

/** "C → Am → F → G" 形式的进行摘要（休止记为 —） */
export function summarizeProgression(segments: ChordSegment[], limit = 16): string {
  const labels = segments.map((s) => s.label ?? '—');
  const trimmed = labels.length > limit ? [...labels.slice(0, limit), '…'] : labels;
  return trimmed.join(' → ');
}

/** 当前播放位置所在的和弦段（用于高亮） */
export function segmentAtBeat(segments: ChordSegment[], beat: number): ChordSegment | null {
  for (const seg of segments) {
    if (beat >= seg.startBeat - 1e-6 && beat < seg.startBeat + seg.beats - 1e-6) return seg;
  }
  return segments.length > 0 ? segments[segments.length - 1] : null;
}

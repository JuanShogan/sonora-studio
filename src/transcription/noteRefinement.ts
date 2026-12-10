import { NoteEvent } from '../types/music';

/**
 * 扒谱结果的后处理（多声部精修）。
 *
 * 真实录音里 STFT 帧会产生大量「同音反复触发」「超短装饰音」与「同拍叠音过多」，
 * 这里用纯函数做四步收尾，既提升可读性，也便于单测。
 */

export interface RefineOptions {
  /** 量化网格；0 或省略表示不吸附时值 */
  grid?: number;
  /** 最短时值（拍），短于此的装饰音会被丢弃 */
  minDurationBeats?: number;
  /** 同音合并允许的最大空隙（拍） */
  maxGapBeats?: number;
  /** 同一时刻最多保留几个音 */
  maxPolyphony?: number;
  /** 时值上限（拍） */
  maxDurationBeats?: number;
}

const DEFAULTS: Required<Omit<RefineOptions, 'grid'>> = {
  minDurationBeats: 0.08,
  maxGapBeats: 0.08,
  maxPolyphony: 4,
  maxDurationBeats: 16,
};

function noteEnd(n: NoteEvent): number {
  return n.startBeat + n.durationBeats;
}

/**
 * 合并同音反复触发：同音高且间隙不超过 maxGapBeats 的相邻音并成一个，
 * 时值取到更晚的结束点，力度取更响的一次。
 */
export function mergeRepeatedAttacks(
  notes: NoteEvent[],
  maxGapBeats = DEFAULTS.maxGapBeats
): NoteEvent[] {
  const sorted = [...notes].sort((a, b) => a.midi - b.midi || a.startBeat - b.startBeat);
  // gap <= 0 表示关闭合并：DSP 引擎的同音再起音本身就是连续同音，不能被并掉
  if (!(maxGapBeats > 0)) {
    return sorted.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
  }
  const merged: NoteEvent[] = [];

  for (const note of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && prev.midi === note.midi && note.startBeat <= noteEnd(prev) + maxGapBeats) {
      prev.durationBeats = Math.max(noteEnd(prev), noteEnd(note)) - prev.startBeat;
      prev.velocity = Math.max(prev.velocity, note.velocity);
      continue;
    }
    merged.push({ ...note });
  }

  return merged.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
}

/** 丢弃超短装饰音（同时兜底一个时值下限，避免 0 时值）。 */
export function dropGraceNotes(notes: NoteEvent[], minDurationBeats: number): NoteEvent[] {
  return notes
    .filter((n) => n.durationBeats >= minDurationBeats)
    .map((n) => ({ ...n, durationBeats: Math.max(minDurationBeats, n.durationBeats) }));
}

/** 同一时刻（默认 0.05 拍内）叠音超过上限时，保留力度最大的若干个。 */
export function limitPolyphony(notes: NoteEvent[], maxPolyphony: number): NoteEvent[] {
  const limit = Math.max(1, Math.floor(maxPolyphony));
  const sorted = [...notes].sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi);
  const kept: NoteEvent[] = [];
  let cluster: NoteEvent[] = [];
  let clusterStart = Number.NaN;

  const flush = () => {
    if (cluster.length === 0) return;
    const chosen = [...cluster]
      .sort((a, b) => b.velocity - a.velocity || b.midi - a.midi)
      .slice(0, limit);
    kept.push(...chosen);
    cluster = [];
  };

  for (const note of sorted) {
    if (Number.isNaN(clusterStart) || Math.abs(note.startBeat - clusterStart) <= 0.05) {
      if (Number.isNaN(clusterStart)) clusterStart = note.startBeat;
      cluster.push(note);
    } else {
      flush();
      clusterStart = note.startBeat;
      cluster = [note];
    }
  }
  flush();

  return kept.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
}

/** 把时值吸附到网格并夹在 [grid, maxDurationBeats] 内。 */
export function snapDurations(
  notes: NoteEvent[],
  grid: number,
  maxDurationBeats = DEFAULTS.maxDurationBeats
): NoteEvent[] {
  if (!(grid > 0)) return notes;
  return notes.map((n) => ({
    ...n,
    durationBeats: Math.min(
      maxDurationBeats,
      Math.max(grid, Math.round(n.durationBeats / grid) * grid)
    ),
  }));
}

/** 完整精修流程：合并同音 → 丢装饰音 → 吸附时值 → 限制叠音 → 排序。 */
export function refineNotes(notes: NoteEvent[], options: RefineOptions = {}): NoteEvent[] {
  const minDuration = options.minDurationBeats ?? DEFAULTS.minDurationBeats;
  const maxGap = options.maxGapBeats ?? DEFAULTS.maxGapBeats;
  const maxPolyphony = options.maxPolyphony ?? DEFAULTS.maxPolyphony;
  const maxDuration = options.maxDurationBeats ?? DEFAULTS.maxDurationBeats;
  const grid = options.grid ?? 0;

  let out = mergeRepeatedAttacks(notes, maxGap);
  out = dropGraceNotes(out, minDuration);
  if (grid > 0) out = snapDurations(out, grid, maxDuration);
  out = limitPolyphony(out, maxPolyphony);
  return out.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
}

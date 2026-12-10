import { describe, expect, it } from 'vitest';
import {
  dropGraceNotes,
  limitPolyphony,
  mergeRepeatedAttacks,
  refineNotes,
  snapDurations,
} from '../transcription/noteRefinement';
import { NoteEvent } from '../types/music';

function note(midi: number, startBeat: number, durationBeats: number, velocity = 0.7): NoteEvent {
  return { id: `n_${midi}_${startBeat}_${durationBeats}`, midi, startBeat, durationBeats, velocity };
}

describe('Note refinement for multi-voice transcription', () => {
  it('merges repeated attacks of the same pitch within the gap window', () => {
    const merged = mergeRepeatedAttacks([note(60, 0, 0.5), note(60, 0.52, 0.5)], 0.08);
    expect(merged).toHaveLength(1);
    expect(merged[0].startBeat).toBe(0);
    expect(merged[0].durationBeats).toBeCloseTo(1.02, 6);
  });

  it('keeps distinct chords and distant repeats apart', () => {
    const notes = [note(60, 0, 1), note(64, 0, 1), note(60, 2, 1)];
    const merged = mergeRepeatedAttacks(notes, 0.08);
    expect(merged).toHaveLength(3);
  });

  it('takes the louder velocity when merging', () => {
    const merged = mergeRepeatedAttacks([note(62, 0, 0.4, 0.3), note(62, 0.41, 0.4, 0.9)], 0.08);
    expect(merged[0].velocity).toBeCloseTo(0.9, 6);
  });

  it('drops grace notes below the minimum duration', () => {
    const kept = dropGraceNotes([note(60, 0, 0.03), note(60, 1, 0.5)], 0.08);
    expect(kept).toHaveLength(1);
    expect(kept[0].durationBeats).toBeCloseTo(0.5, 6);
  });

  it('caps simultaneous notes by loudness', () => {
    const cluster = [0.2, 0.9, 0.5, 0.8, 0.35].map((v, i) => note(60 + i, 0, 1, v));
    const kept = limitPolyphony(cluster, 2);
    expect(kept).toHaveLength(2);
    expect(kept.map((n) => n.velocity).sort()).toEqual([0.8, 0.9]);
  });

  it('does not merge separate onsets when limiting polyphony', () => {
    const notes = [note(60, 0, 1), note(64, 0, 1), note(67, 2, 1), note(71, 2, 1)];
    expect(limitPolyphony(notes, 1)).toHaveLength(2);
  });

  it('snaps durations onto the grid within bounds', () => {
    const snapped = snapDurations([note(60, 0, 0.31), note(62, 1, 0.06)], 0.25, 8);
    expect(snapped[0].durationBeats).toBe(0.25);
    expect(snapped[1].durationBeats).toBe(0.25);
  });

  it('runs the whole pipeline in a stable order', () => {
    const messy = [
      note(72, 1.02, 0.4, 0.4),
      note(60, 0, 0.5, 0.9),
      note(60, 0.52, 0.5, 0.6),
      note(55, 0.01, 0.02, 0.2),
      note(64, 0.0, 0.5, 0.5),
      note(67, 0.0, 0.5, 0.95),
      note(69, 0.0, 0.5, 0.1),
      note(71, 0.0, 0.5, 0.15),
    ];
    const refined = refineNotes(messy, { grid: 0.25, maxPolyphony: 3, minDurationBeats: 0.1 });

    // 起始拍单调不减
    for (let i = 1; i < refined.length; i += 1) {
      expect(refined[i].startBeat).toBeGreaterThanOrEqual(refined[i - 1].startBeat);
    }
    // 力度最低的两个叠音被裁掉，装饰音被丢弃
    expect(refined.some((n) => n.midi === 55)).toBe(false);
    expect(refined.filter((n) => Math.abs(n.startBeat) < 0.01).length).toBeLessThanOrEqual(3);
    // 同音反复已合并
    const c4 = refined.filter((n) => n.midi === 60);
    expect(c4).toHaveLength(1);
    expect(c4[0].durationBeats).toBeGreaterThanOrEqual(1);
  });
});

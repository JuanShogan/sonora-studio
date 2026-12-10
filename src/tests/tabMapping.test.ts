import { describe, expect, it } from 'vitest';
import {
  assignFret,
  buildTabNotes,
  layoutTabMeasure,
  midiToPositions,
  TAB_INSTRUMENTS,
  TAB_TUNINGS,
  tuningForInstrument,
} from '../utils/tabMapping';
import { NoteEvent } from '../types/music';

function note(midi: number, startBeat = 0, durationBeats = 1): NoteEvent {
  return { id: `n_${midi}_${startBeat}`, midi, startBeat, durationBeats, velocity: 0.8 };
}

describe('TAB tuning presets', () => {
  it('picks the tuning that matches the instrument', () => {
    expect(tuningForInstrument('electric_bass').id).toBe('bass');
    expect(tuningForInstrument('pipa').id).toBe('pipa');
    expect(tuningForInstrument('acoustic_guitar').id).toBe('guitar');
    // 非弹拨乐器回退到吉他（示意用）
    expect(tuningForInstrument('violin').id).toBe('guitar');
    expect(TAB_INSTRUMENTS).toContain('electric_guitar');
  });

  it('keeps guitar standard tuning in low-to-high order', () => {
    expect(TAB_TUNINGS.guitar.strings).toEqual([40, 45, 50, 55, 59, 64]);
    expect(TAB_TUNINGS.bass.strings).toHaveLength(4);
    expect(TAB_TUNINGS.pipa.strings).toHaveLength(4);
  });
});

describe('Fret assignment', () => {
  it('lists every playable position for a pitch', () => {
    const positions = midiToPositions(64, TAB_TUNINGS.guitar);
    // E4：高音 E 空弦、B 弦 5 品、G 弦 9 品……
    expect(positions).toContainEqual({ string: 5, fret: 0, midi: 64 });
    expect(positions).toContainEqual({ string: 4, fret: 5, midi: 64 });
    expect(positions).toContainEqual({ string: 3, fret: 9, midi: 64 });
  });

  it('prefers open strings and low positions', () => {
    expect(assignFret(64, TAB_TUNINGS.guitar)).toEqual({ string: 5, fret: 0, midi: 64 });
    expect(assignFret(40, TAB_TUNINGS.guitar)).toEqual({ string: 0, fret: 0, midi: 40 });
    expect(assignFret(43, TAB_TUNINGS.guitar)).toEqual({ string: 0, fret: 3, midi: 43 });
  });

  it('falls back to higher frets when the note is above the nut position', () => {
    expect(assignFret(80, TAB_TUNINGS.guitar)).toEqual({ string: 5, fret: 16, midi: 80 });
  });

  it('returns null when a pitch is out of range', () => {
    expect(assignFret(20, TAB_TUNINGS.guitar)).toBeNull();
    expect(assignFret(90, TAB_TUNINGS.guitar, { maxFret: 12 })).toBeNull();
    expect(midiToPositions(90, TAB_TUNINGS.guitar, 12)).toHaveLength(0);
  });

  it('respects a custom preferred position window', () => {
    // 限制在 12 品以内时，80 号音会选 16 品而不是 null
    const pos = assignFret(80, TAB_TUNINGS.guitar, { maxFret: 19, preferredMaxFret: 3 });
    expect(pos?.fret).toBe(16);
  });
});

describe('TAB layout', () => {
  it('marks unplayable notes and keeps note identity', () => {
    // buildTabNotes 按（起始拍, 音高）排序，所以低音 20 排在前面
    const tab = buildTabNotes([note(64), note(20)], TAB_TUNINGS.guitar);
    expect(tab[0]).toMatchObject({ id: 'n_20_0', playable: false, string: -1 });
    expect(tab[1]).toMatchObject({ id: 'n_64_0', playable: true, string: 5, fret: 0 });
  });

  it('splits notes into measures and normalises x to the measure', () => {
    const tab = buildTabNotes(
      [note(64, 0), note(67, 2), note(60, 4)],
      TAB_TUNINGS.guitar
    );
    const bar1 = layoutTabMeasure(tab, 0, 4);
    expect(bar1.map((n) => Math.round(n.x * 100))).toEqual([0, 50]);
    const bar2 = layoutTabMeasure(tab, 4, 4);
    expect(bar2).toHaveLength(1);
    expect(bar2[0].x).toBe(0);
  });
});

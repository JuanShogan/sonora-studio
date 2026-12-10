import { describe, expect, it } from 'vitest';
import {
  analyzeChords,
  analyzeProjectChords,
  chordLabel,
  identifyChord,
  pitchClassToName,
  segmentAtBeat,
  summarizeProgression,
} from '../utils/chordAnalysis';
import { InstrumentId, NoteEvent, ScoreProject, Track } from '../types/music';

function note(midi: number, startBeat: number, durationBeats = 1): NoteEvent {
  return { id: `n_${midi}_${startBeat}`, midi, startBeat, durationBeats, velocity: 0.8 };
}

function track(instrument: InstrumentId, notes: NoteEvent[], name = instrument): Track {
  return {
    id: `t_${instrument}`,
    name,
    instrument,
    color: '#0a0a0a',
    volume: 0.8,
    pan: 0,
    muted: false,
    solo: false,
    transpose: 0,
    notes,
  };
}

function project(tracks: Track[], numerator = 4): ScoreProject {
  return {
    id: 'p',
    title: 'test',
    bpm: 100,
    timeSignature: { numerator, denominator: 4 },
    keySignature: { tonic: 0, mode: 'major' },
    tracks,
  };
}

const triad = (root: number): NoteEvent[] => [
  note(60 + root, 0, 4),
  note(64 + root, 0, 4),
  note(67 + root, 0, 4),
];

describe('Chord identification', () => {
  it('recognises triads by quality and root', () => {
    expect(identifyChord([0, 4, 7])).toMatchObject({ root: 0, quality: 'maj', label: 'C' });
    expect(identifyChord([9, 0, 4])).toMatchObject({ root: 9, quality: 'min', label: 'Am' });
    expect(identifyChord([4, 7, 11])).toMatchObject({ root: 4, quality: 'min', label: 'Em' });
    expect(identifyChord([11, 2, 5])).toMatchObject({ root: 11, quality: 'dim', label: 'Bdim' });
    expect(identifyChord([7, 0, 2])).toMatchObject({ root: 7, quality: 'sus4', label: 'Gsus4' });
    // {C, D, G} 与 {G, C, D} 音级集合相同：靠低音消歧
    expect(identifyChord([0, 2, 7], { bassPc: 0 })).toMatchObject({ root: 0, quality: 'sus2', label: 'Csus2' });
    expect(identifyChord([0, 2, 7], { bassPc: 7 })).toMatchObject({ root: 7, quality: 'sus4', label: 'Gsus4' });
  });

  it('prefers seventh chords over plain triads when the colour tone is present', () => {
    expect(identifyChord([0, 4, 7, 10])).toMatchObject({ quality: 'dom7', label: 'C7' });
    expect(identifyChord([0, 4, 7, 11])).toMatchObject({ quality: 'maj7', label: 'Cmaj7' });
    expect(identifyChord([2, 5, 9, 0])).toMatchObject({ quality: 'min7', label: 'Dm7' });
    expect(identifyChord([11, 2, 5, 9])).toMatchObject({ quality: 'm7b5', label: 'Bm7b5' });
    expect(identifyChord([5, 9, 0, 4])).toMatchObject({ quality: 'maj7', label: 'Fmaj7' });
  });

  it('writes slash chords for inversions and ignores non-chord bass notes', () => {
    expect(identifyChord([0, 4, 7], { bassPc: 4 })?.label).toBe('C/E');
    expect(identifyChord([0, 4, 7], { bassPc: 7 })?.label).toBe('C/G');
    expect(identifyChord([0, 4, 7], { bassPc: 2 })?.label).toBe('C');
  });

  it('returns null for silence and single notes', () => {
    expect(identifyChord([])).toBeNull();
    expect(identifyChord([7])).toBeNull();
    expect(identifyChord([0])).toBeNull();
  });

  it('formats flat and sharp spellings', () => {
    expect(pitchClassToName(10)).toBe('Bb');
    expect(pitchClassToName(10, false)).toBe('A#');
    expect(chordLabel(10, 'min7')).toBe('Bbm7');
    expect(chordLabel(6, 'maj', null, false)).toBe('F#');
    expect(chordLabel(9, 'min', 4)).toBe('Am/E');
  });
});

describe('Chord progression analysis', () => {
  it('labels each measure and keeps rests as null', () => {
    const chords = analyzeChords(
      [track('grand_piano', [...triad(0), note(65, 4, 4), note(69, 4, 4), note(72, 4, 4)])],
      { beatsPerMeasure: 4, totalBeats: 12 }
    );
    expect(chords.map((c) => c.label)).toEqual(['C', 'F', null]);
    expect(chords[0].startBeat).toBe(0);
    expect(chords[1].startBeat).toBe(4);
    expect(chords[2].confidence).toBe(0);
  });

  it('merges adjacent identical chords into one segment', () => {
    const chords = analyzeChords([track('grand_piano', triad(0).map((n) => ({ ...n, durationBeats: 8 })))], {
      beatsPerMeasure: 4,
      totalBeats: 8,
    });
    expect(chords).toHaveLength(1);
    expect(chords[0]).toMatchObject({ label: 'C', startBeat: 0, beats: 8 });
  });

  it('supports sub-measure windows via beatsPerChord', () => {
    const track1 = track('grand_piano', [
      note(60, 0, 2),
      note(64, 0, 2),
      note(67, 0, 2),
      note(65, 2, 2),
      note(69, 2, 2),
      note(72, 2, 2),
    ]);
    const chords = analyzeChords([track1], { beatsPerMeasure: 4, beatsPerChord: 2, totalBeats: 4 });
    expect(chords.map((c) => c.label)).toEqual(['C', 'F']);
    expect(chords.map((c) => c.beats)).toEqual([2, 2]);
  });

  it('excludes percussion tracks by default and includes them on request', () => {
    const harmony = track('grand_piano', triad(0).map((n) => ({ ...n, durationBeats: 4 })));
    const drums = track('drum_kit', [note(61, 0, 4), note(66, 0, 4)]);

    const withoutDrums = analyzeChords([harmony, drums], { totalBeats: 4 });
    const withDrums = analyzeChords([harmony, drums], { totalBeats: 4, includePercussion: true });

    expect(withoutDrums[0].label).toBe('C');
    expect(withoutDrums[0].confidence).toBeGreaterThan(withDrums[0].confidence);
  });

  it('honours the time signature when analysing a project', () => {
    const proj = project([track('grand_piano', triad(0).map((n) => ({ ...n, durationBeats: 6 })))], 3);
    const chords = analyzeProjectChords(proj);
    expect(chords).toHaveLength(1);
    expect(chords[0]).toMatchObject({ label: 'C', beats: 6 });
  });

  it('summarises the progression and locates the active segment', () => {
    const chords = analyzeChords(
      [track('grand_piano', [...triad(0), note(65, 4, 4), note(69, 4, 4), note(72, 4, 4)])],
      { totalBeats: 8 }
    );
    expect(summarizeProgression(chords)).toBe('C → F');
    expect(summarizeProgression([...chords, ...chords], 3)).toContain('…');
    expect(segmentAtBeat(chords, 0)?.label).toBe('C');
    expect(segmentAtBeat(chords, 3.99)?.label).toBe('C');
    expect(segmentAtBeat(chords, 4)?.label).toBe('F');
    expect(segmentAtBeat(chords, 99)?.label).toBe('F');
    expect(segmentAtBeat([], 1)).toBeNull();
  });
});

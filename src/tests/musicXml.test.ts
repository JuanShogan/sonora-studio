import { describe, expect, it } from 'vitest';
import { InstrumentId, NoteEvent, ScoreProject, Track } from '../types/music';
import {
  escapeXml,
  exportScoreToMusicXml,
  pitchToMusicXmlParts,
  splitNotesAtBarlines,
} from '../utils/musicXml';

function note(midi: number, startBeat: number, durationBeats = 1): NoteEvent {
  return { id: `n_${midi}_${startBeat}`, midi, startBeat, durationBeats, velocity: 0.8 };
}

function track(instrument: InstrumentId, notes: NoteEvent[], name: string = instrument): Track {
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

function project(tracks: Track[], ts = { numerator: 4, denominator: 4 }): ScoreProject {
  return {
    id: 'p',
    title: 'Sonora Test',
    bpm: 100,
    timeSignature: ts,
    keySignature: { tonic: 0, mode: 'major' },
    tracks,
  };
}

describe('MusicXML pitch mapping', () => {
  it('maps MIDI to step/alter/octave', () => {
    expect(pitchToMusicXmlParts(60)).toEqual({ step: 'C', alter: 0, octave: 4 });
    expect(pitchToMusicXmlParts(61)).toEqual({ step: 'C', alter: 1, octave: 4 });
    expect(pitchToMusicXmlParts(71)).toEqual({ step: 'B', alter: 0, octave: 4 });
    expect(pitchToMusicXmlParts(21)).toEqual({ step: 'A', alter: 0, octave: 0 });
  });

  it('escapes XML special characters', () => {
    expect(escapeXml('A & B <Solo> "x"')).toBe('A &amp; B &lt;Solo&gt; &quot;x&quot;');
  });
});

describe('Bar-line splitting with ties', () => {
  it('splits a note crossing the bar-line into two tied segments', () => {
    const segs = splitNotesAtBarlines([note(60, 3.5, 1)], 4);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ startBeat: 3.5, durationBeats: 0.5, tieStart: true, tieStop: false });
    expect(segs[1]).toMatchObject({ startBeat: 4, durationBeats: 0.5, tieStart: false, tieStop: true });
  });

  it('keeps total duration when a note spans several bars', () => {
    const segs = splitNotesAtBarlines([note(67, 1, 10)], 4);
    expect(segs.map((s) => s.durationBeats)).toEqual([3, 4, 3]);
    expect(segs.reduce((sum, s) => sum + s.durationBeats, 0)).toBeCloseTo(10, 6);
    expect(segs.map((s) => s.startBeat)).toEqual([1, 4, 8]);
  });

  it('quantises onsets to the requested grid', () => {
    const segs = splitNotesAtBarlines([note(60, 0.31, 0.9)], 4, 0.25);
    expect(segs[0].startBeat).toBeCloseTo(0.25, 6);
    expect(segs[0].durationBeats).toBeCloseTo(1, 6);
  });
});

describe('MusicXML document export', () => {
  it('writes a partwise score with attributes on the first measure', () => {
    const xml = exportScoreToMusicXml(
      project([track('grand_piano', [note(60, 0, 4), note(64, 0, 4), note(67, 0, 4)], 'Piano')])
    );

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<score-partwise version="4.0">');
    expect(xml).toContain('<score-part id="P1"><part-name>Piano</part-name></score-part>');
    expect(xml).toContain('<divisions>480</divisions>');
    expect(xml).toContain('<key><fifths>0</fifths></key>');
    expect(xml).toContain('<time><beats>4</beats><beat-type>4</beat-type></time>');
    expect(xml).toContain('<step>C</step>');
    expect(xml).toContain('<duration>1920</duration>');
    expect(xml).toContain('<per-minute>100</per-minute>');
    // 4/4 一小节正好放下三个全音符时值 → 只有 1 个 measure
    expect(xml.match(/<measure /g)).toHaveLength(1);
  });

  it('derives the key signature fifths and the time signature from the project', () => {
    const proj = project([track('grand_piano', [note(62, 0, 3)])], { numerator: 6, denominator: 8 });
    proj.keySignature = { tonic: 7, mode: 'major' };
    const xml = exportScoreToMusicXml(proj);
    expect(xml).toContain('<fifths>1</fifths>');
    expect(xml).toContain('<beats>6</beats><beat-type>8</beat-type>');
    // 6/8 折算 3 拍/小节：3 拍音符只占 1 小节
    expect(xml.match(/<measure /g)).toHaveLength(1);
  });

  it('fills gaps with rests so every measure adds up', () => {
    const xml = exportScoreToMusicXml(project([track('grand_piano', [note(60, 1, 1)])]));
    expect(xml).toContain('<rest/>');
    // 2 小节：第 2 小节整小节休止
    expect(xml.match(/<measure /g)).toHaveLength(1);
    expect(xml).toContain('<type>quarter</type>');
  });

  it('splits a long note into tied notes across measures', () => {
    const xml = exportScoreToMusicXml(project([track('grand_piano', [note(60, 3, 3)])]), {
      quantizeBeats: 1,
    });
    expect(xml).toContain('<tie type="start"/>');
    expect(xml).toContain('<tie type="stop"/>');
    expect(xml).toContain('<tied type="start"/>');
    expect(xml).toContain('<tied type="stop"/>');
    expect(xml.match(/<measure /g)).toHaveLength(2);
  });

  it('emits one part per track, skipping percussion unless requested', () => {
    const proj = project([
      track('grand_piano', [note(60, 0, 4)], 'Piano'),
      track('drum_kit', [note(36, 0, 4)], 'Drums'),
      track('violin', [note(76, 0, 4)], 'Violin'),
    ]);
    const withoutDrums = exportScoreToMusicXml(proj);
    expect(withoutDrums.match(/<score-part /g)).toHaveLength(2);
    expect(withoutDrums.match(/<part id=/g)).toHaveLength(2);
    expect(withoutDrums).not.toContain('Drums');

    const withDrums = exportScoreToMusicXml(proj, { includePercussion: true });
    expect(withDrums.match(/<score-part /g)).toHaveLength(3);
    expect(withDrums).toContain('<clef><sign>percussion</sign><line>2</line></clef>');
  });

  it('escapes project and track names', () => {
    const proj = project([track('grand_piano', [note(60, 0, 4)], 'A&B')]);
    proj.title = 'Sonora <Test>';
    const xml = exportScoreToMusicXml(proj);
    expect(xml).toContain('<work-title>Sonora &lt;Test&gt;</work-title>');
    expect(xml).toContain('<part-name>A&amp;B</part-name>');
  });

  it('writes dotted values for dotted durations', () => {
    const xml = exportScoreToMusicXml(project([track('grand_piano', [note(60, 0, 3)])]));
    expect(xml).toContain('<dot/><type>half</type>');
  });
});

import { describe, expect, it } from 'vitest';
import { PRESET_SCORES } from '../data/presets';
import { transcribeAudioSamples } from '../transcription/audioTranscriber';
import { exportScoreToMidi, parseMidiFile } from '../utils/midiCodec';
import { midiToFreq, midiToJianpu, midiToStaffPitch } from '../utils/musicTheory';

/**
 * Helper: Synthesize a realistic multi-harmonic acoustic audio buffer in pure JS for DSP testing.
 */
function synthesizeTestAudio(
  events: { midi: number; startSec: number; durSec: number; amp?: number }[],
  totalSec: number,
  sampleRate = 22050
): Float32Array {
  const len = Math.floor(totalSec * sampleRate);
  const out = new Float32Array(len);

  for (const ev of events) {
    const f0 = midiToFreq(ev.midi);
    const amp = ev.amp ?? 0.65;
    const s0 = Math.max(0, Math.floor(ev.startSec * sampleRate));
    const s1 = Math.min(len, Math.floor((ev.startSec + ev.durSec) * sampleRate));
    const totalSamples = Math.max(1, s1 - s0);

    for (let i = s0; i < s1; i++) {
      const localT = (i - s0) / sampleRate;
      const frac = (i - s0) / totalSamples;
      // Realistic piano-like attack/decay envelope
      const attack = Math.min(1, localT / 0.012);
      const decay = Math.exp(-localT * 2.2);
      const release = frac > 0.88 ? (1 - frac) / 0.12 : 1;
      const env = attack * decay * release;

      // Rich harmonic series (1f, 2f, 3f, 4f)
      const val =
        Math.sin(2 * Math.PI * f0 * localT) * 1.0 +
        Math.sin(2 * Math.PI * f0 * 2 * localT) * 0.48 +
        Math.sin(2 * Math.PI * f0 * 3 * localT) * 0.24 +
        Math.sin(2 * Math.PI * f0 * 4 * localT) * 0.12;
      out[i] += val * env * amp * 0.35;
    }
  }

  return out;
}

describe('Music Theory & Notation Mapping', () => {
  it('maps MIDI notes accurately to Chinese Jianpu across keys', () => {
    // C major: C4 (60) -> 1 (oct 0), D4 (62) -> 2, C5 (72) -> 1 (oct +1), G3 (55) -> 5 (oct -1)
    expect(midiToJianpu(60, { tonic: 0, mode: 'major' })).toEqual({ degree: 1, accidental: '', octaveOffset: 0 });
    expect(midiToJianpu(62, { tonic: 0, mode: 'major' })).toEqual({ degree: 2, accidental: '', octaveOffset: 0 });
    expect(midiToJianpu(72, { tonic: 0, mode: 'major' })).toEqual({ degree: 1, accidental: '', octaveOffset: 1 });
    expect(midiToJianpu(55, { tonic: 0, mode: 'major' })).toEqual({ degree: 5, accidental: '', octaveOffset: -1 });

    // D major: D4 (62) -> 1, F#4 (66) -> 3, A4 (69) -> 5
    expect(midiToJianpu(62, { tonic: 2, mode: 'major' })).toEqual({ degree: 1, accidental: '', octaveOffset: 0 });
    expect(midiToJianpu(66, { tonic: 2, mode: 'major' })).toEqual({ degree: 3, accidental: '', octaveOffset: 0 });
    expect(midiToJianpu(69, { tonic: 2, mode: 'major' })).toEqual({ degree: 5, accidental: '', octaveOffset: 0 });
  });

  it('maps MIDI notes accurately to Staff diatonic steps & key signature accidentals', () => {
    // F#4 (66) in G major needs no accidental because F# is in G major key signature
    const fSharpInG = midiToStaffPitch(66, { tonic: 7, mode: 'major' });
    expect(fSharpInG.accidental).toBe('');
    // F#4 (66) in C major needs a sharp accidental
    const fSharpInC = midiToStaffPitch(66, { tonic: 0, mode: 'major' });
    expect(fSharpInC.accidental).toBe('#');
  });
});

describe('Standard MIDI Codec Roundtrip', () => {
  it('exports and re-imports multi-track presets including percussion track cleanly', () => {
    const modernBand = PRESET_SCORES.find((p) => p.id === 'preset-modern-sunny')!;
    const bytes = exportScoreToMidi(modernBand);
    expect(bytes.length).toBeGreaterThan(200);

    const parsed = parseMidiFile(bytes.buffer as ArrayBuffer, 'modern-band.mid');
    expect(parsed.bpm).toBe(modernBand.bpm);
    expect(parsed.tracks.length).toBe(modernBand.tracks.length);

    const hasDrumTrack = parsed.tracks.some((t) => t.instrument === 'drum_kit');
    expect(hasDrumTrack).toBe(true);

    const origNoteTotal = modernBand.tracks.reduce((s, t) => s + t.notes.length, 0);
    const parsedNoteTotal = parsed.tracks.reduce((s, t) => s + t.notes.length, 0);
    expect(parsedNoteTotal).toBe(origNoteTotal);
  });
});

describe('DSP Audio-to-Score Transcription Engine', () => {
  it('accurately transcribes a realistic harmonic melody audio signal without octave errors', () => {
    // 120 BPM (0.5s per beat): C4 - D4 - E4 - G4 - A4 - G4 - E4 - C4
    const expectedMidis = [60, 62, 64, 67, 69, 67, 64, 60];
    const events = expectedMidis.map((midi, idx) => ({
      midi,
      startSec: 0.1 + idx * 0.5,
      durSec: 0.44,
      amp: 0.8,
    }));

    const pcm = synthesizeTestAudio(events, 4.6, 22050);
    const result = transcribeAudioSamples([pcm], 22050, 'melody-test.wav', {
      mode: 'melody',
      sensitivity: 0.58,
      quantizeGrid: 0.25,
      detectDrums: false,
      maxPolyphony: 1,
    });

    const detectedMidis = result.project.tracks[0].notes.map((n) => n.midi);
    // Verify high recall of exact expected MIDI pitches (no octave shifting!)
    let exactHits = 0;
    for (const m of expectedMidis) {
      if (detectedMidis.includes(m)) exactHits++;
    }
    expect(exactHits).toBe(expectedMidis.length);
    expect(detectedMidis.length).toBeGreaterThanOrEqual(7);
    expect(detectedMidis.length).toBeLessThanOrEqual(10);
    // Key should be C major (0) or relative A minor (9)
    expect([0, 9]).toContain(result.meta.detectedKey.tonic);
  });

  it('transcribes polyphonic bass + harmony + melody and separates into multiple tracks', () => {
    // 4 chords x 1.0s each: C major (C3 + E4 + G4), F major (F2 + C4 + A4), G major (G2 + D4 + B4), C major (C3 + E4 + C5)
    const events = [
      // Beat 0: C
      { midi: 48, startSec: 0.1, durSec: 0.9, amp: 0.72 },
      { midi: 64, startSec: 0.1, durSec: 0.9, amp: 0.62 },
      { midi: 67, startSec: 0.1, durSec: 0.9, amp: 0.78 },
      // Beat 2: F
      { midi: 41, startSec: 1.1, durSec: 0.9, amp: 0.72 },
      { midi: 60, startSec: 1.1, durSec: 0.9, amp: 0.62 },
      { midi: 69, startSec: 1.1, durSec: 0.9, amp: 0.78 },
      // Beat 4: G
      { midi: 43, startSec: 2.1, durSec: 0.9, amp: 0.72 },
      { midi: 62, startSec: 2.1, durSec: 0.9, amp: 0.62 },
      { midi: 71, startSec: 2.1, durSec: 0.9, amp: 0.78 },
      // Beat 6: C
      { midi: 48, startSec: 3.1, durSec: 0.9, amp: 0.72 },
      { midi: 64, startSec: 3.1, durSec: 0.9, amp: 0.62 },
      { midi: 72, startSec: 3.1, durSec: 0.9, amp: 0.8 },
    ];

    const pcm = synthesizeTestAudio(events, 4.4, 22050);
    const result = transcribeAudioSamples([pcm], 22050, 'poly-test.wav', {
      mode: 'multitrack',
      sensitivity: 0.65,
      quantizeGrid: 0.25,
      detectDrums: false,
      maxPolyphony: 4,
    });

    expect(result.project.tracks.length).toBeGreaterThanOrEqual(2);
    const allMidis = new Set(result.project.tracks.flatMap((t) => t.notes.map((n) => n.midi)));
    // Must detect both bass notes and top melody notes cleanly!
    expect(allMidis.has(48) || allMidis.has(41) || allMidis.has(43)).toBe(true);
    expect(allMidis.has(67)).toBe(true);
    expect(allMidis.has(69)).toBe(true);
    expect(allMidis.has(71)).toBe(true);
    expect(allMidis.has(72)).toBe(true);
  });

  it('splits repeated same-pitch notes cleanly (Twinkle Twinkle motif)', () => {
    // 108 BPM (~0.555s/beat): C4 C4 G4 G4 A4 A4 G4
    const beatSec = 60 / 108;
    const motif = [60, 60, 67, 67, 69, 69, 67];
    const events = motif.map((midi, i) => ({
      midi,
      startSec: 0.1 + i * beatSec,
      durSec: beatSec * 0.92,
      amp: 0.82,
    }));

    const pcm = synthesizeTestAudio(events, 0.1 + 7.5 * beatSec, 22050);
    const result = transcribeAudioSamples([pcm], 22050, 'twinkle-repeat.wav', {
      mode: 'melody',
      sensitivity: 0.58,
      quantizeGrid: 0.25,
      detectDrums: false,
      maxPolyphony: 1,
    });

    const notes = result.project.tracks[0].notes;
    // Should detect at least 6 of the 7 repeated notes instead of fusing pairs into 4 blobs
    expect(notes.length).toBeGreaterThanOrEqual(6);
    expect(notes.filter((n) => n.midi === 60).length).toBeGreaterThanOrEqual(2);
    expect(notes.filter((n) => n.midi === 67).length).toBeGreaterThanOrEqual(2);
  });
});

import { describe, expect, it } from 'vitest';
import { PRESET_SCORES } from '../data/presets';
import { transcribeAudioSamples } from '../transcription/audioTranscriber';
import { decodeBasicPitchActivations, decodeNeuralCache } from '../transcription/neuralTranscriber';
import {
  buildTranscribedProject,
  computeSharedAudioFeatures,
  suppressHarmonicGhosts,
} from '../transcription/postProcess';
import {
  computeTrackTimbreProfile,
  getAutoMatchTier,
  matchDrumKitInstrument,
  matchTrackInstrument,
} from '../transcription/timbreClassifier';
import { INSTRUMENT_MAP } from '../data/instruments';
import { exportScoreToMidi, parseMidiFile } from '../utils/midiCodec';
import { midiToFreq, midiToJianpu, midiToStaffPitch } from '../utils/musicTheory';

/**
 * Helper: Synthesize a realistic multi-harmonic acoustic audio buffer in pure JS for DSP testing.
 */
function synthesizeTestAudio(
  events: { midi: number; startSec: number; durSec: number; amp?: number }[],
  totalSec: number,
  sampleRate = 22050,
  detuneCents = 0
): Float32Array {
  const len = Math.floor(totalSec * sampleRate);
  const out = new Float32Array(len);
  const detuneScale = Math.pow(2, detuneCents / 1200);

  for (const ev of events) {
    const f0 = midiToFreq(ev.midi) * detuneScale;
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

  it('calibrates +32 cents detuned audio automatically and resolves deep bass semitones cleanly', () => {
    // Deep bass E1 (28), F1 (29), A1 (33), C2 (36) + mid melody C4 (60), E4 (64), G4 (67) detuned +32 cents!
    const events = [
      { midi: 28, startSec: 0.1, durSec: 0.65, amp: 0.78 },
      { midi: 29, startSec: 0.85, durSec: 0.65, amp: 0.78 },
      { midi: 33, startSec: 1.6, durSec: 0.65, amp: 0.78 },
      { midi: 60, startSec: 2.35, durSec: 0.55, amp: 0.8 },
      { midi: 64, startSec: 3.0, durSec: 0.55, amp: 0.8 },
      { midi: 67, startSec: 3.65, durSec: 0.55, amp: 0.8 },
    ];
    const pcm = synthesizeTestAudio(events, 4.5, 22050, 32);
    const result = transcribeAudioSamples([pcm], 22050, 'detuned-bass.wav', {
      mode: 'piano',
      sensitivity: 0.62,
      quantizeGrid: 0.25,
      detectDrums: false,
      maxPolyphony: 2,
    });

    expect(result.meta.tuningOffsetCents).toBeGreaterThanOrEqual(20);
    expect(result.meta.tuningOffsetCents).toBeLessThanOrEqual(42);
    const detected = new Set(result.project.tracks.flatMap((t) => t.notes.map((n) => n.midi)));
    expect(detected.has(28)).toBe(true);
    expect(detected.has(29)).toBe(true);
    expect(detected.has(60)).toBe(true);
    expect(detected.has(64)).toBe(true);
    expect(detected.has(67)).toBe(true);
  });

  it('handles wide dynamic contrast (quiet verse + loud chorus) without wiping out quiet notes', () => {
    const events = [
      // Quiet intro (0.18 amp)
      { midi: 60, startSec: 0.15, durSec: 0.45, amp: 0.18 },
      { midi: 64, startSec: 0.7, durSec: 0.45, amp: 0.18 },
      { midi: 67, startSec: 1.25, durSec: 0.45, amp: 0.18 },
      // Loud chorus 3.5 seconds later (0.98 amp)
      { midi: 72, startSec: 4.5, durSec: 0.45, amp: 0.98 },
      { midi: 71, startSec: 5.05, durSec: 0.45, amp: 0.98 },
      { midi: 69, startSec: 5.6, durSec: 0.45, amp: 0.98 },
    ];
    const pcm = synthesizeTestAudio(events, 6.4, 22050);
    const result = transcribeAudioSamples([pcm], 22050, 'dynamic-contrast.wav', {
      mode: 'melody',
      sensitivity: 0.58,
      quantizeGrid: 0.25,
      detectDrums: false,
      maxPolyphony: 1,
    });

    const detected = result.project.tracks[0].notes.map((n) => n.midi);
    // Must detect quiet intro notes AND loud chorus notes
    expect(detected).toContain(60);
    expect(detected).toContain(64);
    expect(detected).toContain(72);
    expect(detected).toContain(69);
  });
});

describe('Basic Pitch Neural Activation Decoder & Instant Cache Redecode', () => {
  it('decodes polyphonic neural activations without mutating cached arrays and handles silent audio safely', () => {
    const nFrames = 140;
    const frames: Float32Array[] = Array.from({ length: nFrames }, () => new Float32Array(88));
    const onsets: Float32Array[] = Array.from({ length: nFrames }, () => new Float32Array(88));

    // Note 1: C4 (midi 60 -> bin 39), frames 10..45 with clear onset at 10
    onsets[10][39] = 0.85;
    for (let t = 10; t <= 45; t++) frames[t][39] = 0.78;

    // Note 2: E4 (midi 64 -> bin 43), soft legato sustain with no explicit onset (melodiaTrick recovery)
    for (let t = 55; t <= 95; t++) frames[t][43] = 0.62;

    // Note 3: Low Bass C2 (midi 36 -> bin 15), frames 10..60
    onsets[10][15] = 0.8;
    for (let t = 10; t <= 60; t++) frames[t][15] = 0.72;

    const decodedFull = decodeBasicPitchActivations(frames, onsets, {
      sensitivity: 0.6,
      minNoteMs: 70,
      pitchRange: 'full',
    });
    expect(decodedFull.map((n) => n.midi)).toContain(60);
    expect(decodedFull.map((n) => n.midi)).toContain(64);
    expect(decodedFull.map((n) => n.midi)).toContain(36);

    // Ensure cached arrays were NOT mutated in-place (re-decoding vocal range must still work cleanly)
    expect(frames[10][39]).toBeCloseTo(0.78, 5);
    const decodedVocal = decodeBasicPitchActivations(frames, onsets, {
      sensitivity: 0.6,
      minNoteMs: 70,
      pitchRange: 'vocal',
    });
    expect(decodedVocal.map((n) => n.midi)).toContain(60);
    expect(decodedVocal.map((n) => n.midi)).not.toContain(36);

    // Silent input must return [] with zero NaNs
    const emptyFrames = Array.from({ length: 40 }, () => new Float32Array(88));
    const emptyOnsets = Array.from({ length: 40 }, () => new Float32Array(88));
    expect(decodeBasicPitchActivations(emptyFrames, emptyOnsets, { sensitivity: 0.7, minNoteMs: 70 })).toEqual([]);

    // Full cache decode builds multi-track ScoreProject cleanly
    const features = computeSharedAudioFeatures(new Float32Array(22050 * 2), 22050);
    const res = decodeNeuralCache(
      { fileName: 'neural-demo.wav', frames, onsets, features },
      { mode: 'multitrack', sensitivity: 0.6, quantizeGrid: 0.25, detectDrums: false }
    );
    expect(res.meta.engineUsed).toBe('neural');
    expect(res.meta.totalNotes).toBeGreaterThanOrEqual(3);
  });

  it('classifies acoustic timbre profiles into vocals, rock guitar, felt piano, folk, and 808/latin drum kits', () => {
    const keyC = { tonic: 0, mode: 'major' as const };

    // Expressive soprano vocal with strong vibrato, breath flatness, and sustained envelope
    const vocalProfile = computeTrackTimbreProfile(
      Array.from({ length: 10 }, (_, i) => ({
        midi: 67 + (i % 5),
        startSec: i * 0.5,
        durationSec: 0.45,
        velocity: 0.8,
        avgCentroidHz: 1850,
        rolloffHz: 3400,
        flatness: 0.12,
        attackSharpness: 0.28,
        sustainRatio: 0.78,
        oddRatio: 0.5,
        upperHarmRatio: 0.52,
        vibratoCents: 26,
      })),
      keyC,
      0.12
    );
    const vocalMatch = matchTrackInstrument(vocalProfile, 'melody');
    expect(vocalMatch.instrument).toBe('lead_vocal_soprano');
    expect(vocalMatch.alternatives.length).toBe(3);

    // High-gain rock guitar: bright rolloff, distortion flatness, long sustain
    const rockProfile = computeTrackTimbreProfile(
      Array.from({ length: 8 }, (_, i) => ({
        midi: 57 + (i % 6),
        startSec: i * 0.4,
        durationSec: 0.35,
        velocity: 0.9,
        avgCentroidHz: 2900,
        rolloffHz: 5100,
        flatness: 0.16,
        attackSharpness: 0.76,
        sustainRatio: 0.75,
        oddRatio: 0.54,
        upperHarmRatio: 0.88,
        vibratoCents: 10,
      })),
      keyC,
      0.24
    );
    const rockMatch = matchTrackInstrument(rockProfile, 'melody');
    expect(['overdrive_guitar', 'metal_guitar']).toContain(rockMatch.instrument);

    // Drum kit classifier distinguishes TR-808, Latin Percussion, Tanggu, and Acoustic Drum Kit
    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.42,
        subKickTailRatio: 0.72,
        midHandDrumRatio: 0.2,
        highHatRatio: 0.3,
        pentatonicRatio: 0.5,
      }).instrument
    ).toBe('drum_808');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.4,
        subKickTailRatio: 0.12,
        midHandDrumRatio: 0.68,
        highHatRatio: 0.2,
        pentatonicRatio: 0.4,
      }).instrument
    ).toBe('latin_percussion');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.38,
        subKickTailRatio: 0.18,
        midHandDrumRatio: 0.3,
        highHatRatio: 0.25,
        pentatonicRatio: 0.94,
      }).instrument
    ).toBe('tanggu');
  });

  it('rejects Basic Pitch sustain-tail onset ripples without chopping held notes and removes sub-octave bleed', () => {
    const nFrames = 140;
    const frames: Float32Array[] = Array.from({ length: nFrames }, () => new Float32Array(88));
    const onsets: Float32Array[] = Array.from({ length: nFrames }, () => new Float32Array(88));

    // Held D6 (midi 86 -> bin 65) from frame 10..80 with one strong real onset at 10
    // and two spurious weak sustain-tail ripples at 24 and 46 while frame stays flat at 0.72
    onsets[10][65] = 0.88;
    onsets[24][65] = 0.52;
    onsets[46][65] = 0.51;
    for (let t = 10; t <= 80; t++) frames[t][65] = 0.72;

    // Legitimate re-attack at frame 84 (strong onset + clear prominence)
    onsets[84][65] = 0.9;
    for (let t = 84; t <= 125; t++) frames[t][65] = 0.75;

    const decoded = decodeBasicPitchActivations(frames, onsets, {
      sensitivity: 0.58,
      minNoteMs: 70,
      pitchRange: 'full',
      melodiaTrick: false,
    });
    const d6Notes = decoded.filter((n) => n.midi === 86);
    expect(d6Notes).toHaveLength(2);
    expect(d6Notes[0].durationSec).toBeGreaterThan(0.6);

    // Sub-octave bleed guard: weak 0.10s G4 under strong 0.82s G5 should be suppressed,
    // while a sustained octave bass doubling should be preserved
    const cleaned = suppressHarmonicGhosts([
      { midi: 79, startSec: 5.0, durationSec: 0.82, velocity: 0.9, avgCentroidHz: 1100, attackSharpness: 0.7 },
      { midi: 67, startSec: 5.0, durationSec: 0.1, velocity: 0.42, avgCentroidHz: 1100, attackSharpness: 0.5 },
      { midi: 72, startSec: 7.0, durationSec: 0.8, velocity: 0.88, avgCentroidHz: 1100, attackSharpness: 0.7 },
      { midi: 60, startSec: 7.0, durationSec: 0.75, velocity: 0.48, avgCentroidHz: 1100, attackSharpness: 0.7 },
    ]);
    expect(cleaned.map((n) => n.midi)).toEqual([79, 60, 72]);
  });

  it('classifies wide-range zero-vibrato polyphonic piano music into piano family and keeps intro aligned at Beat 0', () => {
    const keyFm = { tonic: 5, mode: 'minor' as const };
    const pianoNotes = [
      { midi: 86, startSec: 1.7, durationSec: 0.8, velocity: 0.88, avgCentroidHz: 850, rolloffHz: 1350, flatness: 0.12, attackSharpness: 0.65, sustainRatio: 0.62, oddRatio: 0.56, upperHarmRatio: 0.6, vibratoCents: 4 },
      { midi: 80, startSec: 1.71, durationSec: 0.8, velocity: 0.72, avgCentroidHz: 850, rolloffHz: 1350, flatness: 0.12, attackSharpness: 0.65, sustainRatio: 0.62, oddRatio: 0.56, upperHarmRatio: 0.6, vibratoCents: 4 },
      { midi: 44, startSec: 2.5, durationSec: 0.8, velocity: 0.76, avgCentroidHz: 750, rolloffHz: 1200, flatness: 0.12, attackSharpness: 0.65, sustainRatio: 0.65, oddRatio: 0.56, upperHarmRatio: 0.58, vibratoCents: 4 },
      { midi: 32, startSec: 2.5, durationSec: 0.8, velocity: 0.74, avgCentroidHz: 700, rolloffHz: 1150, flatness: 0.12, attackSharpness: 0.65, sustainRatio: 0.68, oddRatio: 0.56, upperHarmRatio: 0.55, vibratoCents: 4 },
      { midi: 72, startSec: 2.5, durationSec: 0.8, velocity: 0.85, avgCentroidHz: 850, rolloffHz: 1350, flatness: 0.12, attackSharpness: 0.65, sustainRatio: 0.62, oddRatio: 0.56, upperHarmRatio: 0.6, vibratoCents: 4 },
    ];
    const prof = computeTrackTimbreProfile(pianoNotes, keyFm, 0.28);
    const melMatch = matchTrackInstrument(prof, 'melody');
    expect(['grand_piano', 'felt_piano', 'electric_piano']).toContain(melMatch.instrument);
    const bassMatch = matchTrackInstrument(prof, 'bass', melMatch.instrument);
    expect(['grand_piano', 'felt_piano']).toContain(bassMatch.instrument);

    // Leading silence (1.7s) before quiet high-register dyad intro: Beat 0 should align cleanly to 0.00
    // and DSP must not hallucinate deep bass ghosts
    const dyadEvents = [
      { midi: 86, startSec: 1.7, durSec: 0.75, amp: 0.28 },
      { midi: 80, startSec: 1.7, durSec: 0.75, amp: 0.22 },
      { midi: 86, startSec: 2.52, durSec: 0.75, amp: 0.28 },
      { midi: 80, startSec: 2.52, durSec: 0.75, amp: 0.22 },
      { midi: 86, startSec: 3.34, durSec: 0.75, amp: 0.28 },
      { midi: 79, startSec: 3.34, durSec: 0.75, amp: 0.26 },
      { midi: 86, startSec: 4.16, durSec: 0.75, amp: 0.28 },
      { midi: 79, startSec: 4.16, durSec: 0.75, amp: 0.26 },
    ];
    const pcm = synthesizeTestAudio(dyadEvents, 5.2, 22050);
    const dspRes = transcribeAudioSamples([pcm], 22050, 'quiet-dyad-intro.wav', {
      mode: 'multitrack',
      sensitivity: 0.58,
      quantizeGrid: 0.25,
      detectDrums: true,
      maxPolyphony: 4,
    });
    const allNotes = dspRes.project.tracks.flatMap((t) => t.notes);
    expect(allNotes.length).toBeGreaterThanOrEqual(6);
    expect(Math.min(...allNotes.map((n) => n.startBeat))).toBe(0);
    expect(dspRes.meta.audioTrimStartSec).toBeGreaterThan(1.5);
    // Must not hallucinate phantom low bass notes (< E3 = 52) during a high-register dyad intro
    expect(allNotes.filter((n) => n.midi < 52)).toHaveLength(0);
  });

  it('matches all 8 drum kits and diverse genre timbres accurately', () => {
    const keyC = { tonic: 0, mode: 'major' as const };

    // 4 new drum kits
    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.45,
        subKickTailRatio: 0.28,
        midHandDrumRatio: 0.2,
        highHatRatio: 0.38,
        pentatonicRatio: 0.5,
        punchKickRatio: 0.42,
        bpm: 128,
      }).instrument
    ).toBe('drum_edm_909');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.38,
        subKickTailRatio: 0.1,
        midHandDrumRatio: 0.25,
        highHatRatio: 0.34,
        pentatonicRatio: 0.48,
        punchKickRatio: 0.16,
        brushNoiseRatio: 0.44,
        leadHint: 'alto_sax',
      }).instrument
    ).toBe('drum_jazz_brush');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.4,
        subKickTailRatio: 0.24,
        midHandDrumRatio: 0.34,
        highHatRatio: 0.1,
        pentatonicRatio: 0.5,
        lofiDarkRatio: 0.72,
        leadHint: 'lofi_keys',
      }).instrument
    ).toBe('drum_lofi_vinyl');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.44,
        subKickTailRatio: 0.32,
        midHandDrumRatio: 0.25,
        highHatRatio: 0.1,
        pentatonicRatio: 0.5,
        epicLowBoomRatio: 0.64,
        leadHint: 'string_ensemble',
      }).instrument
    ).toBe('drum_orchestral_taiko');

    // Pop female vocal vs EDM vocal chop lead
    const popVocalProfile = computeTrackTimbreProfile(
      Array.from({ length: 8 }, (_, i) => ({
        midi: 67 + (i % 5),
        startSec: i * 0.45,
        durationSec: 0.4,
        velocity: 0.82,
        avgCentroidHz: 2370,
        rolloffHz: 4220,
        flatness: 0.126,
        attackSharpness: 0.36,
        sustainRatio: 0.72,
        oddRatio: 0.48,
        upperHarmRatio: 0.64,
        vibratoCents: 18,
      })),
      keyC,
      0.14
    );
    expect(matchTrackInstrument(popVocalProfile, 'melody').instrument).toBe('pop_female_vocal');

    // GameBoy 50% square chiptune
    const chipProfile = computeTrackTimbreProfile(
      Array.from({ length: 8 }, (_, i) => ({
        midi: 64 + (i % 7),
        startSec: i * 0.2,
        durationSec: 0.18,
        velocity: 0.88,
        avgCentroidHz: 2520,
        rolloffHz: 4560,
        flatness: 0.028,
        attackSharpness: 0.94,
        sustainRatio: 0.86,
        oddRatio: 0.94,
        upperHarmRatio: 0.68,
        vibratoCents: 2,
      })),
      keyC,
      0.22
    );
    expect(matchTrackInstrument(chipProfile, 'melody').instrument).toBe('chiptune_square');

    // Orchestral contrabass matches cello/violin lead nicely
    const contraProfile = computeTrackTimbreProfile(
      Array.from({ length: 6 }, (_, i) => ({
        midi: 34 + (i % 4),
        startSec: i * 0.6,
        durationSec: 0.55,
        velocity: 0.8,
        avgCentroidHz: 890,
        rolloffHz: 1820,
        flatness: 0.063,
        attackSharpness: 0.2,
        sustainRatio: 0.84,
        oddRatio: 0.54,
        upperHarmRatio: 0.42,
        vibratoCents: 8,
      })),
      keyC,
      0.1
    );
    expect(matchTrackInstrument(contraProfile, 'bass', 'violin').instrument).toBe('contrabass');
  });

  it('prevents hallucinating exotic/specialty instruments on ordinary songs and keeps solo polyphonic instruments coherent', () => {
    const keyC = { tonic: 0, mode: 'major' as const };

    // Tier classification sanity check
    expect(getAutoMatchTier('grand_piano')).toBe('core');
    expect(getAutoMatchTier('acoustic_guitar')).toBe('core');
    expect(getAutoMatchTier('pop_female_vocal')).toBe('core');
    expect(getAutoMatchTier('waterphone')).toBe('specialty');
    expect(getAutoMatchTier('bagpipes')).toBe('specialty');
    expect(getAutoMatchTier('sitar')).toBe('specialty');
    expect(getAutoMatchTier('oud')).toBe('specialty');
    expect(getAutoMatchTier('phonk_cowbell')).toBe('specialty');

    // Various realistic noisy mixed-audio profiles (even ones with quirky centroids/attacks)
    // must stay in mainstream core/contextual instruments rather than randomly picking exotic specialty timbres
    const ordinaryTestProfiles = [
      // Bright plucked acoustic guitar-like notes
      Array.from({ length: 10 }, (_, i) => ({
        midi: 57 + (i % 7),
        startSec: i * 0.35,
        durationSec: 0.3,
        velocity: 0.78,
        avgCentroidHz: 2450,
        rolloffHz: 4600,
        flatness: 0.09,
        attackSharpness: 0.9,
        sustainRatio: 0.22,
        oddRatio: 0.52,
        upperHarmRatio: 0.74,
        vibratoCents: 3,
      })),
      // Warm breathy mid-register ballad notes (historically prone to duduk / bandoneon / oboe drift)
      Array.from({ length: 10 }, (_, i) => ({
        midi: 55 + (i % 6),
        startSec: i * 0.5,
        durationSec: 0.45,
        velocity: 0.74,
        avgCentroidHz: 1420,
        rolloffHz: 2680,
        flatness: 0.11,
        attackSharpness: 0.24,
        sustainRatio: 0.76,
        oddRatio: 0.62,
        upperHarmRatio: 0.54,
        vibratoCents: 14,
      })),
      // Bright high crystalline chord notes (historically prone to waterphone / singing_bowl / wind_chimes / tubular_bells)
      Array.from({ length: 10 }, (_, i) => ({
        midi: 72 + (i % 6),
        startSec: i * 0.45,
        durationSec: 0.65,
        velocity: 0.7,
        avgCentroidHz: 2650,
        rolloffHz: 4900,
        flatness: 0.08,
        attackSharpness: 0.52,
        sustainRatio: 0.78,
        oddRatio: 0.5,
        upperHarmRatio: 0.35,
        vibratoCents: 6,
      })),
    ];

    for (const notes of ordinaryTestProfiles) {
      const prof = computeTrackTimbreProfile(notes, keyC, 0.22);
      const mel = matchTrackInstrument(prof, 'melody');
      const harm = matchTrackInstrument(prof, 'harmony', mel.instrument);
      expect(getAutoMatchTier(mel.instrument)).not.toBe('specialty');
      expect(getAutoMatchTier(harm.instrument)).not.toBe('specialty');
    }

    // Solo polyphonic acoustic guitar recording (melody + harmony + bass notes, no drums)
    // should NOT invent a fake band — harmony and bass must stay coherent with the solo guitar!
    const soloGuitarRaw = [
      ...Array.from({ length: 12 }, (_, i) => ({
        midi: 64 + (i % 5),
        startSec: 0.1 + i * 0.5,
        durationSec: 0.42,
        velocity: 0.82,
        avgCentroidHz: 1920,
        rolloffHz: 3700,
        flatness: 0.075,
        attackSharpness: 0.82,
        sustainRatio: 0.36,
        oddRatio: 0.5,
        upperHarmRatio: 0.66,
        vibratoCents: 4,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        midi: 55 + (i % 4),
        startSec: 0.1 + i * 0.5,
        durationSec: 0.42,
        velocity: 0.68,
        avgCentroidHz: 1750,
        rolloffHz: 3400,
        flatness: 0.08,
        attackSharpness: 0.78,
        sustainRatio: 0.38,
        oddRatio: 0.52,
        upperHarmRatio: 0.6,
        vibratoCents: 4,
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        midi: 43 + (i % 3) * 2,
        startSec: 0.1 + i * 0.5,
        durationSec: 0.45,
        velocity: 0.74,
        avgCentroidHz: 1580,
        rolloffHz: 3100,
        flatness: 0.085,
        attackSharpness: 0.76,
        sustainRatio: 0.4,
        oddRatio: 0.52,
        upperHarmRatio: 0.56,
        vibratoCents: 3,
      })),
    ];
    const silentFeatures = computeSharedAudioFeatures(new Float32Array(22050 * 7), 22050);
    const soloRes = buildTranscribedProject(
      soloGuitarRaw,
      silentFeatures,
      'solo-guitar.wav',
      { mode: 'multitrack', sensitivity: 0.6, quantizeGrid: 0.25, detectDrums: true, maxPolyphony: 4, minNoteMs: 70 },
      { engineUsed: 'neural' }
    );
    const leadInst = soloRes.project.tracks[0].instrument;
    expect(soloRes.project.tracks.every((t) => !INSTRUMENT_MAP[t.instrument]?.isPercussion)).toBe(true);
    expect(soloRes.project.tracks.every((t) => t.instrument === leadInst)).toBe(true);

    // Ultra-sparse stray low notes (2 notes alongside 40 melody notes) must be folded
    // instead of spawning a phantom bass track with an invented bass instrument
    const sparseBassRaw = [
      ...Array.from({ length: 40 }, (_, i) => ({
        midi: 64 + (i % 7),
        startSec: 0.1 + i * 0.25,
        durationSec: 0.22,
        velocity: 0.8,
        avgCentroidHz: 1850,
        rolloffHz: 3500,
        flatness: 0.08,
        attackSharpness: 0.72,
        sustainRatio: 0.45,
        oddRatio: 0.5,
        upperHarmRatio: 0.6,
        vibratoCents: 4,
      })),
      {
        midi: 40,
        startSec: 2.1,
        durationSec: 0.3,
        velocity: 0.65,
        avgCentroidHz: 1400,
        rolloffHz: 2600,
        flatness: 0.08,
        attackSharpness: 0.7,
        sustainRatio: 0.45,
        oddRatio: 0.5,
        upperHarmRatio: 0.55,
        vibratoCents: 4,
      },
      {
        midi: 43,
        startSec: 6.1,
        durationSec: 0.3,
        velocity: 0.65,
        avgCentroidHz: 1400,
        rolloffHz: 2600,
        flatness: 0.08,
        attackSharpness: 0.7,
        sustainRatio: 0.45,
        oddRatio: 0.5,
        upperHarmRatio: 0.55,
        vibratoCents: 4,
      },
    ];
    const sparseRes = buildTranscribedProject(
      sparseBassRaw,
      silentFeatures,
      'sparse-melody.wav',
      { mode: 'multitrack', sensitivity: 0.6, quantizeGrid: 0.25, detectDrums: false, maxPolyphony: 4, minNoteMs: 70 },
      { engineUsed: 'neural' }
    );
    expect(sparseRes.project.tracks.some((t) => t.name.includes('贝斯'))).toBe(false);
    expect(sparseRes.project.tracks.length).toBe(1);
  });

  it('includes the 11-track 60-bar Call of Duty: Modern Warfare 4 replica preset and matches war drum kits', () => {
    const epic = PRESET_SCORES.find((p) => p.id === 'preset-epic-chinese-war');
    expect(epic).toBeDefined();
    expect(epic!.title).toContain('Modern Warfare 4');
    expect(epic!.bpm).toBe(78);
    expect(epic!.tracks).toHaveLength(11);
    expect(epic!.tracks.every((t) => t.notes.length > 0 && Boolean(INSTRUMENT_MAP[t.instrument]))).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'kamancheh')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'mizmar')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'electric_cello')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'dark_pad')).toBe(true);
    expect(INSTRUMENT_MAP.tactical_pulse_synth).toBeDefined();
    expect(epic!.tracks.some((t) => t.instrument === 'cinematic_braam')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'epic_choir')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'hybrid_epic_bass')).toBe(true);
    expect(epic!.tracks.some((t) => t.instrument === 'drum_industrial_war')).toBe(true);

    // Also verify MIDI export roundtrip on the 60-bar Modern Warfare 4 replica preset
    const midiBytes = exportScoreToMidi(epic!);
    expect(midiBytes.length).toBeGreaterThan(2000);
    const reparsed = parseMidiFile(midiBytes.buffer as ArrayBuffer, 'mw4-replica.mid');
    expect(reparsed.bpm).toBe(78);
    expect(reparsed.tracks.length).toBe(11);

    // Drum classifier matches both drum_industrial_war and chinese_war_drums accurately
    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.46,
        subKickTailRatio: 0.34,
        midHandDrumRatio: 0.3,
        highHatRatio: 0.14,
        pentatonicRatio: 0.52,
        epicLowBoomRatio: 0.64,
        leadHint: 'electric_cello',
      }).instrument
    ).toBe('drum_industrial_war');

    expect(
      matchDrumKitInstrument({
        percussiveRatio: 0.46,
        subKickTailRatio: 0.34,
        midHandDrumRatio: 0.3,
        highHatRatio: 0.14,
        pentatonicRatio: 0.78,
        epicLowBoomRatio: 0.64,
        leadHint: 'suona',
      }).instrument
    ).toBe('chinese_war_drums');
  });
});

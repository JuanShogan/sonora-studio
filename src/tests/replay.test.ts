import { describe, expect, it } from 'vitest';
import { computeSharedAudioFeatures } from '../transcription/postProcess';
import {
  NeuralInferenceCache, refineNeuralNotes, secondsToModelFrame,
} from '../transcription/neuralTranscriber';
import { rankCandidates } from '../transcription/renderMatch';

const base = computeSharedAudioFeatures(new Float32Array(22050));
function cache(): NeuralInferenceCache {
  const features = { ...base, frameRms: new Float32Array(100).fill(1), centroidHopSec: 0.02 };
  const onsets = Array.from({ length: 172 }, () => new Float32Array(88));
  return { features, onsets, frames: [], fileName: 'test.wav' };
}

function note(midi: number, startSec: number, durationSec: number, velocity = 0.85) {
  return { midi, startSec, durationSec, velocity, avgCentroidHz: 1200, attackSharpness: 0.5 };
}

function attack(c: NeuralInferenceCache, midi: number, time: number) {
  c.onsets[secondsToModelFrame(time, c.onsets.length - 1)][midi - 21] = 0.9;
}

describe('neural note cleanup', () => {
  it('clips a terminal decay and ignores a tail re-trigger while retaining a soft new attack', () => {
    const c = cache();
    c.features.frameRms.fill(0.02, 55);
    attack(c, 67, 1.7);
    const notes = [note(60, 0.5, 1.2), note(60, 1.4, 0.2), note(67, 1.7, 0.2, 0.4)];
    const clean = refineNeuralNotes(notes, c);
    expect(clean.map(n => n.midi)).toEqual([60, 67]);
    expect(clean[0].durationSec).toBeCloseTo(0.6);
    expect(notes[0].durationSec).toBe(1.2);
  });

  it('never treats an internal rest as a trailing fade', () => {
    const c = cache();
    c.features.frameRms.fill(0.01, 25, 75);
    const notes = [note(60, 0, 0.5), note(64, 1.5, 0.4)];
    expect(refineNeuralNotes(notes, c)).toEqual(notes);
  });

  it('removes a contained octave partial even when the upper activation arrives first', () => {
    const c = cache();
    const lower = note(43, 0.21, 0.85);
    const upper = note(55, 0.2, 0.3, 0.46);
    expect(refineNeuralNotes([upper, lower], c)).toEqual([lower]);
  });

  it('keeps deliberate octave doubling and distinct re-attacks', () => {
    const c = cache();
    attack(c, 60, 0.5);
    const notes = [note(60, 0, 0.5), note(48, 0, 1), note(60, 0.5, 0.4, 0.45)];
    expect(refineNeuralNotes(notes, c)).toEqual(notes);
  });

  it('joins a weak frame recovery into the preceding note without mutating it', () => {
    const first = note(52, 0, 0.4);
    const clean = refineNeuralNotes([first, note(52, 0.48, 0.4)], cache());
    expect(clean).toHaveLength(1);
    expect(clean[0].durationSec).toBeCloseTo(0.88);
    expect(first.durationSec).toBe(0.4);
  });

  it('keeps a long quiet octave voice', () => {
    const notes = [note(59, 0, 1.4, 0.44), note(47, 0, 3)];
    expect(refineNeuralNotes(notes, cache())).toEqual(notes);
  });
});

describe('timed candidate comparison', () => {
  it('prefers aligned events independent of gain, even with identical time averages', () => {
    const target = Float32Array.of(2, 0, 0, 4);
    const ranked = rankCandidates(target, [
      { instrument: 'grand_piano', data: Float32Array.of(0, 4, 2, 0) },
      { instrument: 'acoustic_guitar', data: Float32Array.of(1, 0, 0, 2) },
    ]);
    expect(ranked[0].instrument).toBe('acoustic_guitar');
    expect(ranked[0].score).toBeCloseTo(1);
    expect(ranked[0].gain).toBeCloseTo(2);
  });

  it('returns zero support when the render or reference is silent', () => {
    const empty = new Float32Array(2);
    const sound = Float32Array.of(3, 2);
    for (const [target, data] of [[empty, sound], [sound, empty]]) {
      const [match] = rankCandidates(target, [{ instrument: 'flute', data }]);
      expect(match.score).toBe(0);
      expect(match.gain).toBe(0);
    }
  });
});

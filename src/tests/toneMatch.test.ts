import { describe, expect, it } from 'vitest';
import {
  analyzeSourceTone,
  applySourceDynamics,
  buildMasteringFromProfile,
  computeMatchedEqBands,
  describeMastering,
  spreadPan,
  TONE_BAND_CENTERS,
  SYNTH_REFERENCE_LTAS_DB,
} from '../audio/toneMatch';
import { NoteEvent, Track } from '../types/music';

const SR = 44100;

/** 造一段"低通很厉害、还有缓慢渐强"的测试音：模拟偏暗、动态起伏大的真实录音 */
function makeSource(seconds = 2): Float32Array[] {
  const n = Math.floor(SR * seconds);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = 0.12 + (t / seconds) * 0.6;
    const white = Math.sin(2 * Math.PI * 220 * t) + 0.5 * Math.sin(2 * Math.PI * 440 * t);
    lp = lp * 0.86 + white * 0.14;
    left[i] = lp * env * 0.5;
    right[i] = left[i] * 0.92;
  }
  return [left, right];
}

function note(midi: number, startBeat: number, durationBeats = 1, velocity = 0.8): NoteEvent {
  return { id: `n_${midi}_${startBeat}`, midi, startBeat, durationBeats, velocity };
}

function track(notes: NoteEvent[]): Track {
  return {
    id: 't1',
    name: 'test',
    instrument: 'grand_piano',
    color: '#000',
    volume: 0.8,
    pan: 0,
    muted: false,
    solo: false,
    transpose: 0,
    notes,
  };
}

describe('tone matching', () => {
  it('extracts a full 1/3-octave profile with finite numbers', () => {
    const profile = analyzeSourceTone(makeSource(), SR);
    expect(profile.bands).toHaveLength(TONE_BAND_CENTERS.length);
    expect(SYNTH_REFERENCE_LTAS_DB).toHaveLength(TONE_BAND_CENTERS.length);
    for (const band of profile.bands) {
      expect(Number.isFinite(band.db)).toBe(true);
      expect(band.db).toBeLessThanOrEqual(0.01);
    }
    expect(profile.peakDb).toBeLessThan(0);
    expect(Number.isFinite(profile.rmsDb)).toBe(true);
    // 模拟的"暗录音"：质心应该明显偏低
    expect(profile.centroidHz).toBeLessThan(3000);
    expect(profile.loudnessCurveDb.length).toBeGreaterThan(4);
  });

  it('produces a matching EQ bounded by the clamp', () => {
    const profile = analyzeSourceTone(makeSource(), SR);
    const target = profile.bands.map((b) => b.db);
    const bands = computeMatchedEqBands(target, SYNTH_REFERENCE_LTAS_DB, 1, 9);
    expect(bands.length).toBeGreaterThan(0);
    for (const band of bands) {
      expect(Math.abs(band.gainDb)).toBeLessThanOrEqual(9.0001);
      expect(band.hz).toBeGreaterThan(20);
      expect(band.q).toBeGreaterThan(0);
    }
  });

  it('keeps the presence band gently shaped so it cannot flip bright ↔ dull', () => {
    const profile = analyzeSourceTone(makeSource(), SR);
    const settings = buildMasteringFromProfile(profile);
    for (const band of settings.eqBands) {
      if (band.hz >= 250 && band.hz <= 7000) {
        expect(band.gainDb).toBeGreaterThanOrEqual(-6.0001);
        expect(band.gainDb).toBeLessThanOrEqual(4.0001);
      }
    }
    expect(settings.width).toBeGreaterThan(0.5);
    expect(settings.loudnessDepth).toBeGreaterThanOrEqual(0);
    expect(settings.loudnessDepth).toBeLessThanOrEqual(0.85);
    expect(describeMastering(settings)).toContain('宽度');
  });

  it('follows the source loudness curve in note velocities', () => {
    const profile = analyzeSourceTone(makeSource(2), SR);
    // 人为造一条"越来越响"的曲线，验证长音会被推得更强
    profile.loudnessCurveDb = Array.from({ length: 32 }, (_, i) => -12 + (i / 31) * 24);
    profile.loudnessHopSec = 0.25;
    const t = track([note(60, 0, 1, 0.6), note(60, 7, 1, 0.6)]);
    const [out] = applySourceDynamics([t], profile, 120, 0);
    expect(out.notes[1].velocity).toBeGreaterThan(out.notes[0].velocity);
    expect(out.notes[0].velocity).toBeGreaterThan(0.22);
    expect(out.notes[1].velocity).toBeLessThanOrEqual(1);
  });

  it('widens pan only when the master width asks for it', () => {
    expect(spreadPan(0, 84, 1)).toBeCloseTo(0, 5);
    expect(spreadPan(0, 84, 1.6)).toBeGreaterThan(0.1);
    expect(spreadPan(0, 36, 1.6)).toBeLessThan(-0.1);
    expect(spreadPan(0.9, 84, 2.4)).toBeLessThanOrEqual(1);
    expect(spreadPan(-0.9, 36, 2.4)).toBeGreaterThanOrEqual(-1);
  });
});

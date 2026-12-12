import {
  InstrumentId,
  KeySignature,
  MasteringSettings,
  NoteEvent,
  ScoreProject,
  SourceToneProfile,
  Track,
  TranscriptionEngine,
  TranscriptionOptions,
  TranscriptionPitchRange,
  TranscriptionResult,
} from '../types/music';
import { INSTRUMENT_MAP } from '../data/instruments';
import { createId, midiToFreq } from '../utils/musicTheory';
import { computeWaveformPeaks, fftRadix2, getHannWindow } from './fft';
import { refineNotes } from './noteRefinement';
import { applySourceDynamics, buildMasteringFromProfile, describeMastering } from '../audio/toneMatch';

import {
  computeTrackTimbreProfile,
  matchDrumKitInstrument,
  matchTrackInstrument,
  NoteTimbreMetrics,
  SOLO_POLYPHONIC_INSTRUMENTS,
  timbreProfileDistance,
} from './timbreClassifier';

export type RawDetectedNote = NoteTimbreMetrics;

export interface SharedAudioFeatures {
  sampleRate: number;
  durationSeconds: number;
  waveformPeaks: number[];
  spectrogramPreview: number[][];
  onsetEnv: Float32Array;
  onsetHopSec: number;
  magFrames: Float32Array[];
  percFrames: Float32Array[];
  percHopSec: number;
  percFftSize: number;
  percussiveRatio: number;
  frameCentroids: Float32Array;
  frameRolloffHz: Float32Array;
  frameFlatness: Float32Array;
  frameRms: Float32Array;
  centroidHopSec: number;
  subKickTailRatio: number;
  midHandDrumRatio: number;
  highHatRatio: number;
  punchKickRatio?: number;
  brushNoiseRatio?: number;
  lofiDarkRatio?: number;
  epicLowBoomRatio?: number;
  percCentroidHz?: number;
  tempoEst: { bpm: number; phaseSec: number };
}

// Krumhansl-Schmuckler pitch-class key profiles
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export const PITCH_RANGE_BOUNDS: Record<TranscriptionPitchRange, [number, number]> = {
  full: [21, 108],
  vocal: [43, 86], // G2 .. D6
  guitar: [40, 88], // E2 .. E6
  bass: [24, 60], // C1 .. C4
};

export function medianSmall(arr: number[], len: number): number {
  for (let i = 1; i < len; i++) {
    const key = arr[i];
    let j = i - 1;
    while (j >= 0 && arr[j] > key) {
      arr[j + 1] = arr[j];
      j--;
    }
    arr[j + 1] = key;
  }
  return arr[len >> 1];
}

export function estimateKeyFromNotes(
  notes: { midi: number; durationSec: number; velocity: number }[]
): KeySignature {
  if (notes.length === 0) return { tonic: 0, mode: 'major' };
  const chroma = new Float64Array(12);
  for (const n of notes) {
    const pc = ((Math.round(n.midi) % 12) + 12) % 12;
    // Lower register notes carry stronger tonal/root anchor weight
    const regWeight = n.midi < 55 ? 1.35 : 1.0;
    chroma[pc] += Math.max(0.06, Math.min(2.5, n.durationSec)) * (0.35 + n.velocity) * regWeight;
  }

  let meanChroma = 0;
  for (let i = 0; i < 12; i++) meanChroma += chroma[i];
  meanChroma /= 12;

  const correlate = (profile: number[], tonic: number) => {
    let meanP = 0;
    for (let i = 0; i < 12; i++) meanP += profile[i];
    meanP /= 12;
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < 12; i++) {
      const a = chroma[(i + tonic) % 12] - meanChroma;
      const b = profile[i] - meanP;
      num += a * b;
      denA += a * a;
      denB += b * b;
    }
    return denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : -1;
  };

  let bestScore = -Infinity;
  let bestKey: KeySignature = { tonic: 0, mode: 'major' };

  for (let tonic = 0; tonic < 12; tonic++) {
    const maj = correlate(MAJOR_PROFILE, tonic);
    if (maj > bestScore) {
      bestScore = maj;
      bestKey = { tonic, mode: 'major' };
    }
    const min = correlate(MINOR_PROFILE, tonic);
    if (min > bestScore) {
      bestScore = min;
      bestKey = { tonic, mode: 'minor' };
    }
  }
  return bestKey;
}

/**
 * High-precision BPM + beat-phase estimator using local-mean-subtracted onset flux,
 * harmonic autocorrelation comb, and parabolic sub-frame lag interpolation (~0.2 BPM precision).
 */
export function estimateTempoAndPhase(
  onsetEnv: Float32Array,
  hopSec: number
): { bpm: number; phaseSec: number } {
  const n = onsetEnv.length;
  if (n < 32) return { bpm: 110, phaseSec: 0 };

  // Local moving-average subtraction (~0.5s window) keeps rhythmic peaks crisp across quiet/loud sections
  const halfSmooth = Math.max(4, Math.round(0.25 / hopSec));
  const centered = new Float32Array(n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + onsetEnv[i];

  let meanCentered = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - halfSmooth);
    const b = Math.min(n, i + halfSmooth + 1);
    const localMean = (prefix[b] - prefix[a]) / (b - a);
    const v = Math.max(0, onsetEnv[i] - localMean * 0.85);
    centered[i] = v;
    meanCentered += v;
  }
  meanCentered /= n;

  const minBpm = 56;
  const maxBpm = 192;
  const minLag = Math.max(4, Math.floor(60 / (maxBpm * hopSec)));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(60 / (minBpm * hopSec)));

  if (maxLag <= minLag + 2) return { bpm: 110, phaseSec: 0 };

  const scores = new Float64Array(maxLag + 2);
  let bestScore = -1;
  let bestLag = Math.round(60 / (112 * hopSec));

  for (let lag = minLag; lag <= maxLag; lag++) {
    let ac = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      ac += centered[i] * centered[i + lag];
    }
    let normAc = ac / Math.max(1, limit);

    // Reinforce 2x lag (two-beat bar pulse) and 0.5x lag (eighth-note subdivision)
    if (lag * 2 < n) {
      let ac2 = 0;
      const limit2 = n - lag * 2;
      for (let i = 0; i < limit2; i++) {
        ac2 += centered[i] * centered[i + lag * 2];
      }
      normAc += 0.36 * (ac2 / Math.max(1, limit2));
    }
    const halfLag = Math.round(lag * 0.5);
    if (halfLag >= 3 && halfLag < n) {
      let acHalf = 0;
      const limitH = n - halfLag;
      for (let i = 0; i < limitH; i++) {
        acHalf += centered[i] * centered[i + halfLag];
      }
      normAc += 0.16 * (acHalf / Math.max(1, limitH));
    }

    const bpm = 60 / (lag * hopSec);
    // Log-normal perceptual tempo prior centered at 112 BPM (sigma = 0.58 octaves)
    const tempoPrior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 112) / 0.58, 2));
    const score = normAc * tempoPrior;
    scores[lag] = score;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Parabolic interpolation around bestLag for sub-frame BPM accuracy!
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const yL = scores[bestLag - 1];
    const yC = scores[bestLag];
    const yR = scores[bestLag + 1];
    const denom = yL - 2 * yC + yR;
    if (Math.abs(denom) > 1e-12) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (yL - yR)) / denom));
      refinedLag = bestLag + delta;
    }
  }

  let bpm = Math.round(60 / (refinedLag * hopSec));
  // Prefer natural tempo range (68..176 BPM) if half/double has strong energy
  if (bpm < 68 && bpm * 2 <= 176) {
    const doubleLag = Math.round(refinedLag / 2);
    if (doubleLag >= minLag && scores[doubleLag] > bestScore * 0.55) {
      bpm *= 2;
      refinedLag /= 2;
    }
  } else if (bpm > 176 && bpm / 2 >= 68) {
    const halfLag = Math.round(refinedLag * 2);
    if (halfLag <= maxLag && scores[halfLag] > bestScore * 0.55) {
      bpm = Math.round(bpm / 2);
      refinedLag *= 2;
    }
  }
  bpm = Math.max(58, Math.min(188, bpm));

  // Estimate downbeat phase offset using fractional beat stepping
  const beatFrames = 60 / (bpm * hopSec);
  const phaseSteps = Math.max(8, Math.min(64, Math.round(beatFrames)));
  let bestPhase = 0;
  let bestPhaseEnergy = -1;
  for (let p = 0; p < phaseSteps; p++) {
    const phaseF = (p / phaseSteps) * beatFrames;
    let sum = 0;
    for (let f = phaseF; f < n - 1; f += beatFrames) {
      const idx = Math.floor(f);
      const frac = f - idx;
      sum += centered[idx] * (1 - frac) + centered[idx + 1] * frac;
    }
    if (sum > bestPhaseEnergy) {
      bestPhaseEnergy = sum;
      bestPhase = phaseF;
    }
  }

  // Keep beat 0 anchored close to first real musical onset so playback & original audio stay tightly aligned
  const firstOnset = centered.findIndex((v) => v > meanCentered * 1.5);
  let phaseSec = bestPhase * hopSec;
  if (firstOnset >= 0) {
    const firstSec = firstOnset * hopSec;
    const beatSec = 60 / bpm;
    // Pick the beat-grid phase closest to (and <=) firstSec
    while (phaseSec > firstSec + 0.04) phaseSec -= beatSec;
    if (phaseSec < 0) phaseSec = Math.max(0, firstSec - 0.02);
  } else {
    phaseSec = 0;
  }

  return { bpm, phaseSec: Math.max(0, phaseSec) };
}

/**
 * Computes fast shared audio features on 22.05kHz mono PCM:
 * - Multi-band sharp onset flux (2048 FFT, 256 hop = 11.6 ms)
 * - Accurate sub-frame BPM & beat phase
 * - Visual spectrogram preview (120 x 32)
 * - Sharp 2048-pt HPSS percussive spectrogram for drum detection
 * - Spectral centroid contour for instrument timbre classification
 */
export function computeSharedAudioFeatures(
  samples: Float32Array,
  sampleRate = 22050
): SharedAudioFeatures {
  const durationSeconds = samples.length / sampleRate;
  const waveformPeaks = computeWaveformPeaks(samples, 160);

  const fftSize = 2048;
  const halfFft = fftSize >> 1;
  const hopSize = 256; // 11.6 ms for razor-sharp tempo & drum onset tracking
  const onsetHopSec = hopSize / sampleRate;
  const maxBin = Math.min(halfFft, Math.ceil((9500 * fftSize) / sampleRate));
  const numFrames = Math.max(1, Math.floor(samples.length / hopSize) + 1);
  const window = getHannWindow(fftSize);

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const prevLogMag = new Float32Array(maxBin);
  const onsetEnv = new Float32Array(numFrames);

  // Store every 2nd frame (512 hop = 23.2 ms) for HPSS, spectrogram & centroids
  const percStep = 2;
  const percHopSec = (hopSize * percStep) / sampleRate;
  const numPercFrames = Math.ceil(numFrames / percStep);
  const magFrames: Float32Array[] = new Array(numPercFrames);
  const frameCentroids = new Float32Array(numPercFrames);
  const frameRolloffHz = new Float32Array(numPercFrames);
  const frameFlatness = new Float32Array(numPercFrames);
  const frameRms = new Float32Array(numPercFrames);

  const bassEndBin = Math.min(maxBin - 1, Math.ceil((220 * fftSize) / sampleRate));
  const midEndBin = Math.min(maxBin - 1, Math.ceil((2400 * fftSize) / sampleRate));
  const flatStartBin = Math.max(2, Math.floor((380 * fftSize) / sampleRate));
  const flatEndBin = Math.min(maxBin - 1, Math.ceil((5400 * fftSize) / sampleRate));
  const binHz = sampleRate / fftSize;

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize - halfFft;
    for (let i = 0; i < fftSize; i++) {
      const sIdx = start + i;
      const sample = sIdx >= 0 && sIdx < samples.length ? samples[sIdx] : 0;
      re[i] = sample * window[i];
      im[i] = 0;
    }
    fftRadix2(re, im);

    let bassFlux = 0;
    let midFlux = 0;
    let highFlux = 0;

    const saveMag = f % percStep === 0;
    const pIdx = f >> 1;
    const mag = saveMag ? new Float32Array(maxBin) : null;
    let centNum = 0;
    let centDen = 0;
    let energySqSum = 0;
    let flatLogSum = 0;
    let flatLinSum = 0;
    let flatCount = 0;

    for (let k = 1; k < maxBin; k++) {
      const m = Math.hypot(re[k], im[k]);
      const lm = Math.log1p(m * 6);
      if (f > 0) {
        const diff = lm - prevLogMag[k];
        if (diff > 0) {
          if (k <= bassEndBin) bassFlux += diff;
          else if (k <= midEndBin) midFlux += diff;
          else highFlux += diff;
        }
      }
      prevLogMag[k] = lm;
      if (mag) {
        mag[k] = m;
        if (k >= 2) {
          centNum += m * (k * binHz);
          centDen += m;
          energySqSum += m * m;
        }
        if (k >= flatStartBin && k <= flatEndBin) {
          flatLogSum += Math.log(m + 1e-6);
          flatLinSum += m + 1e-6;
          flatCount++;
        }
      }
    }

    onsetEnv[f] =
      (bassFlux / Math.max(1, bassEndBin)) * 1.45 +
      (midFlux / Math.max(1, midEndBin - bassEndBin)) * 1.2 +
      (highFlux / Math.max(1, maxBin - midEndBin)) * 0.7;

    if (mag && pIdx < numPercFrames) {
      magFrames[pIdx] = mag;
      frameCentroids[pIdx] = centDen > 1e-6 ? centNum / centDen : 1000;
      frameRms[pIdx] = Math.sqrt(energySqSum / Math.max(1, maxBin));

      // 85% spectral magnitude roll-off (consistent with linear-magnitude spectral centroid)
      let cumMag = 0;
      const targetMag = centDen * 0.85;
      let rollHz = 2200;
      for (let k = 2; k < maxBin; k++) {
        cumMag += mag[k];
        if (cumMag >= targetMag) {
          rollHz = k * binHz;
          break;
        }
      }
      frameRolloffHz[pIdx] = rollHz;

      // Spectral flatness (geometric mean / arithmetic mean)
      const gMean = flatCount > 0 ? Math.exp(flatLogSum / flatCount) : 0;
      const aMean = flatCount > 0 ? flatLinSum / flatCount : 1;
      frameFlatness[pIdx] = aMean > 1e-6 ? Math.min(1, gMean / aMean) : 0.05;
    }
  }

  // Sharp 7-point HPSS on 2048-pt spectrogram for clean percussive energy
  const percFrames: Float32Array[] = new Array(numPercFrames);
  const tempBuf = new Array<number>(9);
  const halfWin = 3;
  let totalHarmEnergy = 0;
  let totalPercEnergy = 0;

  for (let f = 0; f < numPercFrames; f++) {
    const mag = magFrames[f] ?? new Float32Array(maxBin);
    const perc = new Float32Array(maxBin);
    for (let k = 1; k < maxBin; k++) {
      let cT = 0;
      const t0 = Math.max(0, f - halfWin);
      const t1 = Math.min(numPercFrames - 1, f + halfWin);
      for (let tf = t0; tf <= t1; tf++) {
        tempBuf[cT++] = magFrames[tf][k];
      }
      const hEst = medianSmall(tempBuf, cT);

      let cF = 0;
      const k0 = Math.max(1, k - halfWin);
      const k1 = Math.min(maxBin - 1, k + halfWin);
      for (let kf = k0; kf <= k1; kf++) {
        tempBuf[cF++] = mag[kf];
      }
      const pEst = medianSmall(tempBuf, cF);

      const h2 = hEst * hEst;
      const p2 = pEst * pEst;
      const denom = h2 + p2 + 1e-12;
      const hVal = mag[k] * (h2 / denom);
      const pVal = mag[k] * (p2 / denom);
      perc[k] = pVal;
      totalHarmEnergy += hVal;
      totalPercEnergy += pVal;
    }
    percFrames[f] = perc;
  }

  const percussiveRatio = totalPercEnergy / Math.max(1e-6, totalHarmEnergy + totalPercEnergy);

  // Build compact visual spectrogram preview (120 time cols x 32 log-freq rows)
  const specCols = 120;
  const specRows = 32;
  const spectrogramPreview: number[][] = [];
  let maxSpecCell = 1e-5;
  for (let col = 0; col < specCols; col++) {
    const fIdx = Math.min(numPercFrames - 1, Math.floor((col / specCols) * numPercFrames));
    const mag = magFrames[fIdx] ?? new Float32Array(maxBin);
    const column = new Array<number>(specRows).fill(0);
    for (let row = 0; row < specRows; row++) {
      const midiA = 33 + (row / specRows) * 60;
      const midiB = 33 + ((row + 1) / specRows) * 60;
      const binA = Math.max(1, Math.floor((midiToFreq(midiA) * fftSize) / sampleRate));
      const binB = Math.min(maxBin - 1, Math.ceil((midiToFreq(midiB) * fftSize) / sampleRate));
      let peak = 0;
      for (let b = binA; b <= binB; b++) {
        if (mag[b] > peak) peak = mag[b];
      }
      const logVal = Math.log1p(peak * 0.65);
      column[row] = logVal;
      if (logVal > maxSpecCell) maxSpecCell = logVal;
    }
    spectrogramPreview.push(column);
  }
  for (let col = 0; col < specCols; col++) {
    for (let row = 0; row < specRows; row++) {
      spectrogramPreview[col][row] = Math.round((spectrogramPreview[col][row] / maxSpecCell) * 100) / 100;
    }
  }

  const tempoEst = estimateTempoAndPhase(onsetEnv, onsetHopSec);

  // Measure percussion band ratios for automatic drum kit classification (8 kits)
  const subHiBin = Math.min(maxBin - 1, Math.max(3, Math.ceil((85 * fftSize) / sampleRate)));
  const punchHiBin = Math.min(maxBin - 1, Math.max(subHiBin + 1, Math.ceil((180 * fftSize) / sampleRate)));
  const handLoBin = Math.min(maxBin - 1, Math.floor((200 * fftSize) / sampleRate));
  const handHiBin = Math.min(maxBin - 1, Math.ceil((900 * fftSize) / sampleRate));
  const brushLoBin = Math.min(maxBin - 1, Math.floor((2400 * fftSize) / sampleRate));
  const brushHiBin = Math.min(maxBin - 1, Math.ceil((5200 * fftSize) / sampleRate));
  const hatLoBin = Math.min(maxBin - 1, Math.floor((5200 * fftSize) / sampleRate));

  let subPercSum = 0;
  let subHarmTailSum = 0;
  let punchPercSum = 0;
  let handPercSum = 0;
  let brushPercSum = 0;
  let hatPercSum = 0;
  let totalPercBand = 1e-6;
  let allPercEnergy = 1e-6;
  let percCentNum = 0;

  for (let f = 0; f < numPercFrames; f++) {
    const p = percFrames[f];
    const m = magFrames[f];
    if (!p || !m) continue;
    for (let k = 2; k <= subHiBin; k++) {
      subPercSum += p[k];
      // Booming 808 kicks carry strong sustained tonal sub energy alongside percussive attack
      subHarmTailSum += Math.max(0, m[k] - p[k]);
      totalPercBand += p[k];
    }
    for (let k = subHiBin + 1; k <= punchHiBin; k++) {
      punchPercSum += p[k];
    }
    for (let k = handLoBin; k <= handHiBin; k++) {
      handPercSum += p[k];
      totalPercBand += p[k];
    }
    for (let k = brushLoBin; k < brushHiBin; k++) {
      brushPercSum += p[k];
    }
    for (let k = hatLoBin; k < maxBin; k++) {
      hatPercSum += p[k];
      totalPercBand += p[k];
    }
    for (let k = 2; k < maxBin; k++) {
      allPercEnergy += p[k];
      percCentNum += p[k] * (k * binHz);
    }
  }

  const subKickTailRatio =
    subPercSum > 1e-4 ? Math.min(1, (subHarmTailSum / (subHarmTailSum + subPercSum * 3.5)) * 1.45) : 0;
  const midHandDrumRatio = Math.min(1, handPercSum / totalPercBand);
  const highHatRatio = Math.min(1, hatPercSum / totalPercBand);
  const punchKickRatio = Math.min(1, punchPercSum / allPercEnergy);
  const brushNoiseRatio = Math.min(1, brushPercSum / allPercEnergy);
  const epicLowBoomRatio = Math.min(1, (subPercSum + punchPercSum * 0.55) / allPercEnergy);
  const percCentroidHz = percCentNum / allPercEnergy;
  const lofiDarkRatio = Math.max(0, Math.min(1, 1 - (percCentroidHz - 600) / 2600));

  return {
    sampleRate,
    durationSeconds,
    waveformPeaks,
    spectrogramPreview,
    onsetEnv,
    onsetHopSec,
    magFrames,
    percFrames,
    percHopSec,
    percFftSize: fftSize,
    percussiveRatio,
    frameCentroids,
    frameRolloffHz,
    frameFlatness,
    frameRms,
    centroidHopSec: percHopSec,
    subKickTailRatio,
    midHandDrumRatio,
    highHatRatio,
    punchKickRatio,
    brushNoiseRatio,
    lofiDarkRatio,
    epicLowBoomRatio,
    percCentroidHz,
    tempoEst,
  };
}

/**
 * Enrich detected notes (from either Basic Pitch neural model or DSP engine) with rich 8-dimensional
 * acoustic timbre measurements sampled directly from the audio STFT at each note's exact span.
 */
export function annotateNoteTimbre(
  notes: RawDetectedNote[],
  features: SharedAudioFeatures
): RawDetectedNote[] {
  const {
    frameCentroids,
    frameRolloffHz,
    frameFlatness,
    frameRms,
    magFrames,
    percFftSize,
    sampleRate,
    centroidHopSec,
    onsetEnv,
    onsetHopSec,
  } = features;
  if (frameCentroids.length === 0) return notes;

  // Local onset prefix sum so quiet intros aren't crushed against loud choruses
  const onsetN = onsetEnv.length;
  const onsetPrefix = new Float64Array(onsetN + 1);
  for (let i = 0; i < onsetN; i++) onsetPrefix[i + 1] = onsetPrefix[i] + onsetEnv[i];
  const localOnsetHalf = Math.max(8, Math.round(0.55 / Math.max(1e-4, onsetHopSec)));
  const maxBin = magFrames[0]?.length ?? 0;

  return notes.map((n) => {
    const f0 = Math.max(0, Math.min(frameCentroids.length - 1, Math.floor(n.startSec / centroidHopSec)));
    const fEnd = Math.max(
      f0,
      Math.min(frameCentroids.length - 1, Math.ceil((n.startSec + Math.min(1.0, n.durationSec)) / centroidHopSec))
    );

    let cSum = 0;
    let rSum = 0;
    let flSum = 0;
    let cCnt = 0;
    let earlyHarmPeak = 1e-5;
    let tailHarmSum = 0;
    let tailCnt = 0;
    const midSplit = f0 + Math.max(2, Math.floor((fEnd - f0) * 0.58));

    // Harmonic odd/even, upper-overtone ratios, and pitch-isolated decay sampled at exact harmonic bins k*freq
    const baseHz = midiToFreq(n.midi);
    let oddSum = 0;
    let evenSum = 0;
    let h1Sum = 0;
    let upperSum = 0;

    const noteHarmAt = (fIdx: number): number => {
      const mag = magFrames[fIdx];
      if (!mag || maxBin <= 8) return frameRms[fIdx] ?? 0;
      let eSum = 0;
      for (let h = 1; h <= 4; h++) {
        const b = Math.round((baseHz * h * percFftSize) / sampleRate);
        if (b < 1 || b >= maxBin - 1) break;
        eSum += Math.max(mag[b - 1], mag[b], mag[b + 1]);
      }
      return eSum;
    };

    for (let f = f0; f <= fEnd; f++) {
      cSum += frameCentroids[f];
      rSum += frameRolloffHz[f] ?? 2200;
      flSum += frameFlatness[f] ?? 0.08;
      cCnt++;

      const harmE = noteHarmAt(f);
      if (f <= f0 + 3 && harmE > earlyHarmPeak) earlyHarmPeak = harmE;
      if (f >= midSplit) {
        tailHarmSum += harmE;
        tailCnt++;
      }

      const mag = magFrames[f];
      if (mag && maxBin > 8 && f <= f0 + 10) {
        for (let h = 1; h <= 6; h++) {
          const b = Math.round((baseHz * h * percFftSize) / sampleRate);
          if (b < 1 || b >= maxBin - 1) break;
          const e = Math.max(mag[b - 1], mag[b], mag[b + 1]);
          if (h === 1) h1Sum += e;
          else upperSum += e;
          if (h % 2 === 1) oddSum += e;
          else evenSum += e;
        }
      }
    }

    const oIdx = Math.max(0, Math.min(onsetN - 1, Math.round(n.startSec / onsetHopSec)));
    const localPeakOnset = Math.max(
      onsetEnv[Math.max(0, oIdx - 1)] ?? 0,
      onsetEnv[oIdx] ?? 0,
      onsetEnv[Math.min(onsetN - 1, oIdx + 1)] ?? 0
    );
    const oa = Math.max(0, oIdx - localOnsetHalf);
    const ob = Math.min(onsetN, oIdx + localOnsetHalf + 1);
    const localMeanOnset = Math.max(1e-5, (onsetPrefix[ob] - onsetPrefix[oa]) / Math.max(1, ob - oa));
    const attackSharpness = Math.max(0.16, Math.min(1, localPeakOnset / (localMeanOnset * 2.8)));

    // Only measure decay ratio on notes long enough to reveal decay; blend with pitch-specific decay
    const tailAvg = tailCnt > 0 ? tailHarmSum / tailCnt : earlyHarmPeak * 0.48;
    const rawSustain = tailAvg / Math.max(1e-5, earlyHarmPeak);
    const durScale = n.durationSec < 0.35 ? 0.55 : 1.0;
    const sustainRatio = Math.max(0.1, Math.min(1, rawSustain * durScale + 0.45 * (1 - durScale)));
    const oddRatio = oddSum + evenSum > 1e-5 ? oddSum / (oddSum + evenSum) : 0.52;
    const upperHarmRatio = h1Sum + upperSum > 1e-5 ? upperSum / (h1Sum + upperSum) : 0.5;

    return {
      ...n,
      avgCentroidHz: cCnt > 0 ? cSum / cCnt : n.avgCentroidHz,
      rolloffHz: cCnt > 0 ? rSum / cCnt : n.rolloffHz,
      flatness: cCnt > 0 ? flSum / cCnt : n.flatness,
      attackSharpness,
      sustainRatio,
      oddRatio,
      upperHarmRatio,
    };
  });
}

/**
 * Removes weak harmonic ghost notes (+12, +19, +24 semitones) that trigger simultaneously
 * with a substantially louder fundamental and have no independent sustain tail.
 */
export function suppressHarmonicGhosts(notes: RawDetectedNote[]): RawDetectedNote[] {
  if (notes.length <= 1) return notes;
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || a.midi - b.midi);
  const keep = new Uint8Array(sorted.length).fill(1);
  const ghostIntervals = [12, 19, 24];

  for (let i = 0; i < sorted.length; i++) {
    const cand = sorted[i];
    if (!keep[i]) continue;
    const candEnd = cand.startSec + cand.durationSec;

    for (let j = 0; j < sorted.length; j++) {
      if (i === j || !keep[j]) continue;
      const base = sorted[j];
      if (base.startSec > cand.startSec + 0.055) break;
      if (Math.abs(base.startSec - cand.startSec) > 0.048) continue;

      const diff = cand.midi - base.midi;
      if (ghostIntervals.includes(diff)) {
        const baseEnd = base.startSec + base.durationSec;
        const velRatioLimit = diff === 12 ? 0.44 : diff === 19 ? 0.56 : 0.62;
        if (cand.velocity < base.velocity * velRatioLimit && candEnd <= baseEnd + 0.08) {
          keep[i] = 0;
          break;
        }
      } else if (diff === -12) {
        // Also suppress weak, ultra-short sub-octave CNN bleed directly underneath a much stronger upper note
        if (
          cand.velocity < base.velocity * 0.56 &&
          cand.durationSec < Math.min(0.18, base.durationSec * 0.35)
        ) {
          keep[i] = 0;
          break;
        }
      }
    }
  }

  return sorted.filter((_, idx) => keep[idx] === 1);
}

/**
 * Extracts Kick (36), Snare (38), Closed Hi-Hat (42), and Crash/Open Hat (49)
 * using local adaptive thresholds on the HPSS percussive spectrogram.
 */
export function extractDrumsFromFeatures(
  features: SharedAudioFeatures,
  sensitivity: number
): RawDetectedNote[] {
  const { percFrames, percHopSec, percFftSize, sampleRate, percussiveRatio } = features;
  const numFrames = percFrames.length;
  if (percussiveRatio < 0.28 || numFrames < 16) return [];
  const maxBin = percFrames[0]?.length ?? 0;
  if (maxBin < 16) return [];

  const toBin = (hz: number) => Math.max(1, Math.min(maxBin - 1, Math.round((hz * percFftSize) / sampleRate)));
  const lowEnd = toBin(140);
  const midStart = toBin(200);
  const midEnd = toBin(1900);
  const snapStart = toBin(2200);
  const snapEnd = toBin(5500);
  const hiStart = toBin(5500);

  const bandEnv = (b0: number, b1: number) => {
    const arr = new Float32Array(numFrames);
    const width = Math.max(1, b1 - b0 + 1);
    for (let f = 0; f < numFrames; f++) {
      const p = percFrames[f];
      let sum = 0;
      for (let k = b0; k <= b1; k++) sum += p[k];
      arr[f] = sum / width;
    }
    return arr;
  };

  const kickEnv = bandEnv(2, lowEnd);
  const snareBody = bandEnv(midStart, midEnd);
  const snareWire = bandEnv(snapStart, snapEnd);
  const snareEnv = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    // True snare has both mid shell body and wire crispness
    snareEnv[f] = snareBody[f] * 0.55 + snareWire[f] * 0.75;
  }
  const hihatEnv = bandEnv(hiStart, maxBin - 1);

  const extractBandHits = (
    env: Float32Array,
    midi: number,
    localMult: number,
    minPeakFactor: number,
    minGapSec: number
  ): RawDetectedNote[] => {
    let mean = 0;
    let peak = 0;
    for (let f = 0; f < numFrames; f++) {
      mean += env[f];
      if (env[f] > peak) peak = env[f];
    }
    mean /= numFrames;
    if (peak < mean * minPeakFactor || peak < 0.16) return [];

    // Local adaptive median baseline (±0.5s) handles verse/chorus drum dynamics cleanly
    const winHalf = Math.max(4, Math.round(0.45 / percHopSec));
    const minGap = Math.max(4, Math.round(minGapSec / percHopSec));
    const globalFloor = peak * Math.max(0.18, 0.44 - sensitivity * 0.22);
    const hits: RawDetectedNote[] = [];
    let lastF = -minGap;

    for (let f = 1; f < numFrames - 1; f++) {
      if (f - lastF < minGap) continue;
      if (!(env[f] >= env[f - 1] && env[f] > env[f + 1])) continue;

      const a = Math.max(0, f - winHalf);
      const b = Math.min(numFrames - 1, f + winHalf);
      let localSum = 0;
      for (let j = a; j <= b; j++) localSum += env[j];
      const localMean = localSum / (b - a + 1);

      const thresh = Math.max(globalFloor, localMean * (localMult - sensitivity * 0.35));
      if (env[f] >= thresh) {
        hits.push({
          midi,
          startSec: f * percHopSec,
          durationSec: 0.16,
          velocity: Math.max(0.38, Math.min(0.95, Math.pow(env[f] / peak, 0.72))),
          avgCentroidHz: 500,
          attackSharpness: 1,
        });
        lastF = f;
      }
    }
    return hits;
  };

  const kicks = extractBandHits(kickEnv, 36, 2.55, 2.9, 0.13);
  const snares = extractBandHits(snareEnv, 38, 2.75, 3.0, 0.14);
  const hats = extractBandHits(hihatEnv, 42, 2.45, 2.7, 0.1);
  const allHits = [...kicks, ...snares, ...hats];

  // Guard against false-positive drum tracks on solo tonal instruments (piano hammer / guitar pluck / strumming):
  // real drum tracks exhibit sustained rhythmic density and multiple percussion components (not sparse single-band transients)
  const hitsPerSec = allHits.length / Math.max(1, features.durationSeconds);
  const activeComponents =
    (kicks.length >= 2 ? 1 : 0) + (snares.length >= 2 ? 1 : 0) + (hats.length >= 2 ? 1 : 0);
  if (allHits.length < 6 || hitsPerSec < 0.45) {
    return [];
  }
  if (activeComponents < 2 && !(kicks.length >= 6 && hitsPerSec >= 0.85)) {
    return [];
  }
  if (features.highHatRatio < 0.045 && percussiveRatio < 0.36 && hitsPerSec < 1.0) {
    return [];
  }
  return allHits;
}

/**
 * Refines integer BPM within ±3 BPM around the onset-autocorrelation estimate by minimizing
 * 1/4-beat grid phase residual of strong detected note onsets (with extra weight on the opening).
 */
export function refineBpmFromNotes(
  notes: RawDetectedNote[],
  baseBpm: number
): number {
  if (notes.length < 16) return baseBpm;
  // Cluster simultaneous chord notes (within 32ms) into distinct rhythmic attack times
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec);
  const attacks: { sec: number; weight: number }[] = [];
  for (const n of sorted) {
    const last = attacks[attacks.length - 1];
    if (last && n.startSec - last.sec <= 0.032) {
      last.weight = Math.max(last.weight, n.velocity);
    } else {
      attacks.push({ sec: n.startSec, weight: n.velocity });
    }
  }
  if (attacks.length < 12) return baseBpm;

  const origin = attacks[0].sec;
  const lo = Math.max(55, baseBpm - 3);
  const hi = Math.min(195, baseBpm + 3);
  let bestBpm = baseBpm;
  let bestCost = Infinity;

  for (let cand = lo; cand <= hi; cand++) {
    const secPerBeat = 60 / cand;
    let cost = 0;
    let wSum = 0;
    for (const a of attacks) {
      const beats = (a.sec - origin) / secPerBeat;
      const distQuarter = Math.abs(beats * 4 - Math.round(beats * 4)) / 4; // 0..0.125 beats
      // Slight preference for tight alignment in the first 45s (intro/verse) where drift is most audible
      const earlyBoost = a.sec - origin < 45 ? 1.35 : 1.0;
      const w = a.weight * earlyBoost;
      cost += distQuarter * w;
      wSum += w;
    }
    const avgCost = cost / Math.max(1e-6, wSum);
    // Tiny tie-breaker favoring baseBpm when differences are negligible
    const penalized = avgCost + Math.abs(cand - baseBpm) * 0.0015;
    if (penalized < bestCost) {
      bestCost = penalized;
      bestBpm = cand;
    }
  }
  return bestBpm;
}

export function quantizeNotesToBeats(
  rawNotes: RawDetectedNote[],
  bpm: number,
  originSec: number,
  grid: 0 | 0.25 | 0.5,
  maxPolyphony = 4
): NoteEvent[] {
  const secPerBeat = 60 / bpm;
  const sortedRaw = [...rawNotes].sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);

  // Micro-cluster simultaneous chord notes (<= 28ms apart) so chord tones never split across grid boundaries
  const alignedStarts = new Float64Array(sortedRaw.length);
  if (grid > 0 && sortedRaw.length > 0) {
    let i = 0;
    while (i < sortedRaw.length) {
      let j = i + 1;
      let wTime = sortedRaw[i].startSec * sortedRaw[i].velocity;
      let wTotal = sortedRaw[i].velocity;
      while (j < sortedRaw.length && sortedRaw[j].startSec - sortedRaw[i].startSec <= 0.028) {
        wTime += sortedRaw[j].startSec * sortedRaw[j].velocity;
        wTotal += sortedRaw[j].velocity;
        j++;
      }
      const anchor = wTotal > 0 ? wTime / wTotal : sortedRaw[i].startSec;
      for (let k = i; k < j; k++) alignedStarts[k] = anchor;
      i = j;
    }
  } else {
    for (let i = 0; i < sortedRaw.length; i++) alignedStarts[i] = sortedRaw[i].startSec;
  }

  const out: NoteEvent[] = [];

  for (let idx = 0; idx < sortedRaw.length; idx++) {
    const r = sortedRaw[idx];
    let startBeat = Math.max(0, (alignedStarts[idx] - originSec) / secPerBeat);
    let durBeats = Math.max(0.125, r.durationSec / secPerBeat);

    if (grid > 0) {
      startBeat = Math.round(startBeat / grid) * grid;
      durBeats = Math.max(grid, Math.round(durBeats / grid) * grid);
    } else {
      startBeat = Math.round(startBeat * 100) / 100;
      durBeats = Math.round(durBeats * 100) / 100;
    }

    out.push({
      id: createId('an'),
      midi: Math.max(21, Math.min(108, Math.round(r.midi))),
      startBeat,
      durationBeats: Math.min(16, durBeats),
      velocity: Math.max(0.18, Math.min(0.96, r.velocity)),
    });
  }

  out.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi || b.velocity - a.velocity);
  const deduped: NoteEvent[] = [];
  for (const n of out) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.midi === n.midi && Math.abs(prev.startBeat - n.startBeat) < 0.08) {
      prev.durationBeats = Math.max(prev.durationBeats, n.durationBeats);
      prev.velocity = Math.max(prev.velocity, n.velocity);
    } else {
      deduped.push(n);
    }
  }

  // Keep repeated same-pitch notes intact while capping extreme simultaneous note stacks
  return refineNotes(deduped, {
    maxPolyphony: Math.max(6, maxPolyphony),
    maxGapBeats: 0,
    minDurationBeats: 0,
    grid: 0,
  });
}

export function guessLeadInstrument(
  notes: RawDetectedNote[],
  key: KeySignature,
  percussiveRatio: number
): { instrument: InstrumentId; reason: string; alternatives: InstrumentId[] } {
  const profile = computeTrackTimbreProfile(notes, key, percussiveRatio);
  return matchTrackInstrument(profile, 'melody');
}

/**
 * Continuity-aware melody voice extraction: chooses one coherent melodic note per onset slice,
 * preferring upper register + strong amplitude + smooth voice-leading from the previous melody pitch.
 */
function extractContinuityMelody(rawNotes: RawDetectedNote[]): RawDetectedNote[] {
  if (rawNotes.length === 0) return [];
  const sorted = [...rawNotes].sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);
  const clusters: RawDetectedNote[][] = [];
  for (const n of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(last[0].startSec - n.startSec) <= 0.065) {
      last.push(n);
    } else {
      clusters.push([n]);
    }
  }

  const melody: RawDetectedNote[] = [];
  let prevMidi: number | null = null;

  for (const cluster of clusters) {
    if (cluster.length === 1) {
      melody.push(cluster[0]);
      prevMidi = cluster[0].midi;
      continue;
    }

    let best = cluster[0];
    let bestScore = -Infinity;
    for (const cand of cluster) {
      // Favor upper voice & higher velocity, plus smooth continuation from previous pitch
      const registerScore = (cand.midi - 48) * 0.045;
      const velScore = cand.velocity * 1.4;
      const continuityPenalty =
        prevMidi === null ? 0 : Math.min(24, Math.abs(cand.midi - prevMidi)) * 0.055;
      const score = registerScore + velScore - continuityPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    melody.push(best);
    prevMidi = best.midi;
  }

  return melody;
}

export interface BuildProjectExtras {
  engineUsed: TranscriptionEngine;
  tuningOffsetCents?: number;
  fallbackReason?: string;
  /** 原曲音色画像：有它才能做音色匹配母带 */
  toneProfile?: SourceToneProfile;
}

/**
 * Builds the final multi-track or single-track ScoreProject + TranscriptionResult from raw detected notes
 * and shared audio features. Used identically by both the Basic Pitch Neural Engine and the Multi-Resolution DSP Engine.
 */
export function buildTranscribedProject(
  inputRawNotes: RawDetectedNote[],
  features: SharedAudioFeatures,
  fileName: string,
  options: TranscriptionOptions,
  extras: BuildProjectExtras
): TranscriptionResult {
  const pitchRange: TranscriptionPitchRange = options.pitchRange ?? 'full';
  const [minAllowedMidi, maxAllowedMidi] = PITCH_RANGE_BOUNDS[pitchRange];

  // Filter pitch range + suppress harmonic ghost overtones
  const rangeFiltered = inputRawNotes.filter(
    (n) =>
      n.midi >= minAllowedMidi &&
      n.midi <= maxAllowedMidi &&
      n.durationSec >= Math.max(0.035, (options.minNoteMs ?? 70) / 1000 * 0.8)
  );
  const cleanedNotes = suppressHarmonicGhosts(rangeFiltered).sort(
    (a, b) => a.startSec - b.startSec || b.midi - a.midi
  );

  const baseBpm = Math.max(45, Math.min(220, Math.round(options.bpmOverride ?? features.tempoEst.bpm)));
  const detectedBpm = options.bpmOverride
    ? baseBpm
    : refineBpmFromNotes(cleanedNotes, baseBpm);

  // Anchor Beat 0 tightly to the first real musical note (trimming leading silence cleanly)
  // so Beat 0 lands on .00 (not .25), barlines align cleanly, and A/B audio starts on the first note!
  const earliestNoteSec = cleanedNotes.length > 0 ? cleanedNotes[0].startSec : 0;
  let quantizeOriginSec = 0;
  if (cleanedNotes.length > 0) {
    const beatSec = 60 / detectedBpm;
    const maxPhaseSlack = options.quantizeGrid > 0
      ? Math.min(0.035, beatSec * options.quantizeGrid * 0.35)
      : Math.min(0.035, beatSec * 0.08);
    let alignedPhase = features.tempoEst.phaseSec;
    while (alignedPhase + beatSec <= earliestNoteSec + 0.015) {
      alignedPhase += beatSec;
    }
    quantizeOriginSec =
      alignedPhase >= 0 &&
      alignedPhase <= earliestNoteSec &&
      earliestNoteSec - alignedPhase <= maxPhaseSlack
        ? alignedPhase
        : Math.max(0, earliestNoteSec);
  }

  const detectedKey = estimateKeyFromNotes(cleanedNotes);

  // Ensure every note has full 8-dimensional acoustic timbre measurements from the audio STFT
  let enrichedNotes = annotateNoteTimbre(cleanedNotes, features);

  // Micro-cluster simultaneous chord onsets (<= 28ms) BEFORE voice separation so notes struck
  // together across Melody / Harmony / Bass tracks always quantize to the exact same beat slot
  if (options.quantizeGrid > 0 && enrichedNotes.length > 1) {
    const clustered: RawDetectedNote[] = enrichedNotes.map((n) => ({ ...n }));
    let ci = 0;
    while (ci < clustered.length) {
      let cj = ci + 1;
      let wTime = clustered[ci].startSec * clustered[ci].velocity;
      let wTotal = clustered[ci].velocity;
      while (cj < clustered.length && clustered[cj].startSec - clustered[ci].startSec <= 0.028) {
        wTime += clustered[cj].startSec * clustered[cj].velocity;
        wTotal += clustered[cj].velocity;
        cj++;
      }
      if (cj - ci > 1 && wTotal > 0) {
        const anchor = wTime / wTotal;
        for (let ck = ci; ck < cj; ck++) {
          clustered[ck].startSec = anchor;
        }
      }
      ci = cj;
    }
    enrichedNotes = clustered;
  }
  const fullProfile = computeTrackTimbreProfile(enrichedNotes, detectedKey, features.percussiveRatio);
  const drumRaw = options.detectDrums ? extractDrumsFromFeatures(features, options.sensitivity) : [];
  const hasRealDrums = drumRaw.length >= 6;

  const tracks: Track[] = [];
  const hints: {
    trackName: string;
    instrument: InstrumentId;
    reason: string;
    alternatives?: InstrumentId[];
  }[] = [];

  if (options.mode === 'piano') {
    const pianoMatch = matchTrackInstrument(fullProfile, 'piano');
    const pianoNotes = quantizeNotesToBeats(
      enrichedNotes,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid,
      Math.max(4, options.maxPolyphony)
    );
    tracks.push({
      id: createId('trk'),
      name: '识别全音域主轨',
      instrument: pianoMatch.instrument,
      color: '#f59e0b',
      volume: 0.86,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: pianoNotes,
    });
    hints.push({
      trackName: '识别全音域主轨',
      instrument: pianoMatch.instrument,
      reason: pianoMatch.reason,
      alternatives: pianoMatch.alternatives,
    });
  } else if (options.mode === 'melody') {
    const monoRaw = extractContinuityMelody(enrichedNotes);
    const leadGuess = guessLeadInstrument(monoRaw, detectedKey, features.percussiveRatio);
    const melNotes = quantizeNotesToBeats(
      monoRaw,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid,
      1
    );
    tracks.push({
      id: createId('trk'),
      name: '识别主旋律轨',
      instrument: leadGuess.instrument,
      color: '#38bdf8',
      volume: 0.88,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: melNotes,
    });
    hints.push({
      trackName: '识别主旋律轨',
      instrument: leadGuess.instrument,
      reason: leadGuess.reason,
      alternatives: leadGuess.alternatives,
    });
  } else {
    // Smart voice-leading multi-track separation: Melody + Harmony + Bass
    const melodyRaw: RawDetectedNote[] = [];
    const harmonyRaw: RawDetectedNote[] = [];
    const bassRaw: RawDetectedNote[] = [];

    const clusters: RawDetectedNote[][] = [];
    for (const n of enrichedNotes) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(last[0].startSec - n.startSec) <= 0.07) {
        last.push(n);
      } else {
        clusters.push([n]);
      }
    }

    const hasLowAndHigh =
      enrichedNotes.some((n) => n.midi < 54) && enrichedNotes.some((n) => n.midi >= 64);
    let prevMelodyMidi: number | null = null;

    for (const cluster of clusters) {
      cluster.sort((a, b) => b.midi - a.midi);
      if (cluster.length === 1) {
        const only = cluster[0];
        if (hasLowAndHigh && only.midi < 52) {
          bassRaw.push(only);
        } else {
          melodyRaw.push(only);
          prevMelodyMidi = only.midi;
        }
        continue;
      }

      const bottom = cluster[cluster.length - 1];
      let melodyIdx = 0;
      if (cluster.length >= 2 && prevMelodyMidi !== null) {
        const top0 = cluster[0];
        const top1 = cluster[1];
        if (
          top1.midi >= 56 &&
          top1.velocity > top0.velocity * 1.15 &&
          Math.abs(top1.midi - prevMelodyMidi) + 4 < Math.abs(top0.midi - prevMelodyMidi)
        ) {
          melodyIdx = 1;
        }
      }

      const lead = cluster[melodyIdx];
      if (lead.midi >= 54) {
        melodyRaw.push(lead);
        prevMelodyMidi = lead.midi;
      } else {
        bassRaw.push(lead);
      }

      for (let i = 0; i < cluster.length; i++) {
        if (i === melodyIdx) continue;
        const item = cluster[i];
        if (item === bottom && hasLowAndHigh && item.midi < 54) {
          bassRaw.push(item);
        } else {
          harmonyRaw.push(item);
        }
      }
    }

    // Fold ultra-sparse stray voice fragments back into main voices so 1–3 ghost notes never spawn a fake instrument track
    const totalRawMelodic = melodyRaw.length + harmonyRaw.length + bassRaw.length;
    const minVoiceNotes = Math.max(3, Math.round(totalRawMelodic * 0.035));
    if (bassRaw.length > 0 && bassRaw.length < minVoiceNotes && melodyRaw.length >= 8) {
      if (harmonyRaw.length >= minVoiceNotes) harmonyRaw.push(...bassRaw);
      else melodyRaw.push(...bassRaw);
      bassRaw.length = 0;
    }
    if (harmonyRaw.length > 0 && harmonyRaw.length < minVoiceNotes && melodyRaw.length >= 8) {
      melodyRaw.push(...harmonyRaw);
      harmonyRaw.length = 0;
    }

    const leadProfile = computeTrackTimbreProfile(melodyRaw, detectedKey, features.percussiveRatio);
    const leadGuess = matchTrackInstrument(leadProfile, 'melody');
    const leadIsSoloPoly = SOLO_POLYPHONIC_INSTRUMENTS.has(leadGuess.instrument);
    const leadDef = INSTRUMENT_MAP[leadGuess.instrument];

    const melNotes = quantizeNotesToBeats(
      melodyRaw,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid,
      Math.max(2, options.maxPolyphony)
    );
    const harmNotes = quantizeNotesToBeats(
      harmonyRaw,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid,
      Math.max(4, options.maxPolyphony)
    );
    const bassNotes = quantizeNotesToBeats(
      bassRaw,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid,
      2
    );

    const engineTag = extras.engineUsed === 'neural' ? 'AI 神经' : 'DSP 增强';

    if (melNotes.length > 0) {
      tracks.push({
        id: createId('trk'),
        name: `主旋律轨 (${engineTag})`,
        instrument: leadGuess.instrument,
        color: '#f59e0b',
        volume: 0.88,
        pan: -0.06,
        muted: false,
        solo: false,
        transpose: 0,
        notes: melNotes,
      });
      hints.push({
        trackName: '主旋律轨',
        instrument: leadGuess.instrument,
        reason: leadGuess.reason,
        alternatives: leadGuess.alternatives,
      });
    }

    if (harmNotes.length > 0) {
      const harmProfile = computeTrackTimbreProfile(harmonyRaw, detectedKey, features.percussiveRatio);
      const rawHarmMatch = matchTrackInstrument(harmProfile, 'harmony', leadGuess.instrument);
      const harmDist = timbreProfileDistance(leadProfile, harmProfile);
      const keepSameAsLead =
        leadIsSoloPoly &&
        ((!hasRealDrums && harmDist < 0.45) || (hasRealDrums && harmDist < 0.24));
      const harmInstrument = keepSameAsLead ? leadGuess.instrument : rawHarmMatch.instrument;
      const harmReason = keepSameAsLead
        ? `与主旋律同源声学特征，沿用「${leadDef?.shortLabel ?? leadGuess.instrument}」避免误加额外音色`
        : rawHarmMatch.reason;
      const harmAlternatives = keepSameAsLead
        ? [rawHarmMatch.instrument, ...rawHarmMatch.alternatives].filter((id) => id !== harmInstrument).slice(0, 3)
        : rawHarmMatch.alternatives;

      tracks.push({
        id: createId('trk'),
        name: `和声伴奏轨 (${engineTag})`,
        instrument: harmInstrument,
        color: '#38bdf8',
        volume: 0.72,
        pan: 0.14,
        muted: false,
        solo: false,
        transpose: 0,
        notes: harmNotes,
      });
      hints.push({
        trackName: '和声伴奏轨',
        instrument: harmInstrument,
        reason: harmReason,
        alternatives: harmAlternatives,
      });
    }

    if (bassNotes.length > 0) {
      const bassProfile = computeTrackTimbreProfile(bassRaw, detectedKey, features.percussiveRatio);
      const rawBassMatch = matchTrackInstrument(bassProfile, 'bass', leadGuess.instrument);
      const bassDist = timbreProfileDistance(leadProfile, bassProfile);
      const fitsLeadRange = bassProfile.avgMidi >= (leadDef?.range[0] ?? 24) - 2;
      const keepSameBassAsLead = leadIsSoloPoly && !hasRealDrums && fitsLeadRange && bassDist < 0.48;
      const bassInstrument = keepSameBassAsLead ? leadGuess.instrument : rawBassMatch.instrument;
      const bassReason = keepSameBassAsLead
        ? `与主旋律同源低音声部，沿用「${leadDef?.shortLabel ?? leadGuess.instrument}」避免强加额外贝斯`
        : rawBassMatch.reason;
      const bassAlternatives = keepSameBassAsLead
        ? [rawBassMatch.instrument, ...rawBassMatch.alternatives].filter((id) => id !== bassInstrument).slice(0, 3)
        : rawBassMatch.alternatives;

      tracks.push({
        id: createId('trk'),
        name: `低音贝斯轨 (${engineTag})`,
        instrument: bassInstrument,
        color: '#34d399',
        volume: 0.84,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: bassNotes,
      });
      hints.push({
        trackName: '低音贝斯轨',
        instrument: bassInstrument,
        reason: bassReason,
        alternatives: bassAlternatives,
      });
    }
  }

  // Optional Drum Track Extraction from sharp HPSS percussive spectrogram with acoustic kit classification
  if (hasRealDrums) {
    const drumMatch = matchDrumKitInstrument({
      percussiveRatio: features.percussiveRatio,
      subKickTailRatio: features.subKickTailRatio,
      midHandDrumRatio: features.midHandDrumRatio,
      highHatRatio: features.highHatRatio,
      pentatonicRatio: fullProfile.pentatonicRatio,
      punchKickRatio: features.punchKickRatio,
      brushNoiseRatio: features.brushNoiseRatio,
      lofiDarkRatio: features.lofiDarkRatio,
      epicLowBoomRatio: features.epicLowBoomRatio,
      percCentroidHz: features.percCentroidHz,
      bpm: detectedBpm,
      leadHint: hints[0]?.instrument,
    });
    const drumNotes = quantizeNotesToBeats(
      drumRaw,
      detectedBpm,
      quantizeOriginSec,
      options.quantizeGrid || 0.25,
      4
    );
    tracks.push({
      id: createId('trk'),
      name: '打击乐鼓组轨 (HPSS)',
      instrument: drumMatch.instrument,
      color: '#f97316',
      volume: 0.74,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: drumNotes,
    });
    hints.push({
      trackName: '打击乐鼓组轨',
      instrument: drumMatch.instrument,
      reason: drumMatch.reason,
      alternatives: drumMatch.alternatives,
    });
  }

  // Fallback empty track if silent audio
  if (tracks.length === 0) {
    tracks.push({
      id: createId('trk'),
      name: '识别乐谱轨',
      instrument: 'grand_piano',
      color: '#f59e0b',
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [],
    });
  }

  const totalNotes = tracks.reduce((sum, t) => sum + t.notes.length, 0);
  const cleanTitle = fileName.replace(/\.[^.]+$/, '') || '音频扒谱作品';
  const modeLabel = extras.engineUsed === 'neural' ? 'Basic Pitch AI 神经扒谱' : '多分辨率 DSP 扒谱';

  // 用原曲响度曲线重写力度 + 生成音色匹配母带参数
  const toneProfile = extras.toneProfile;
  const finalTracks = toneProfile
    ? applySourceDynamics(tracks, toneProfile, detectedBpm, quantizeOriginSec)
    : tracks;
  let mastering: MasteringSettings | undefined;
  if (toneProfile) {
    mastering = { ...buildMasteringFromProfile(toneProfile), sourceOffsetSec: quantizeOriginSec };
  }

  const project: ScoreProject = {
    id: createId('proj'),
    title: `${cleanTitle} (扒谱)`,
    subtitle: `${modeLabel} · ${detectedBpm} BPM · ${finalTracks.length} 轨道 · ${totalNotes} 音符`,
    bpm: detectedBpm,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: detectedKey,
    tracks: finalTracks,
    sourceAudioName: fileName,
    mastering,
    toneProfile,
  };

  return {
    project,
    meta: {
      durationSeconds: features.durationSeconds,
      detectedBpm,
      detectedKey,
      totalNotes,
      waveformPeaks: features.waveformPeaks,
      spectrogramPreview: features.spectrogramPreview,
      detectedInstrumentHints: hints,
      engineUsed: extras.engineUsed,
      audioTrimStartSec: quantizeOriginSec,
      tuningOffsetCents: extras.tuningOffsetCents ?? 0,
      fallbackReason: extras.fallbackReason,
      toneProfile,
      masteringSummary: mastering ? describeMastering(mastering) : undefined,
    },
  };
}

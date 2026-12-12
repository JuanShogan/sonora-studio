import {
  TranscriptionOptions,
  TranscriptionResult,
} from '../types/music';
import { midiToFreq } from '../utils/musicTheory';
import { analyzeSourceTone } from '../audio/toneMatch';
import { downmixAndResample, fftRadix2, getHannWindow } from './fft';
import {
  buildTranscribedProject,
  computeSharedAudioFeatures,
  medianSmall,
  RawDetectedNote,
} from './postProcess';

export interface TranscriptionProgress {
  stage: string;
  progress: number; // 0..100
  detail: string;
}

export const DEFAULT_TRANSCRIPTION_OPTIONS: TranscriptionOptions = {
  engine: 'neural',
  mode: 'multitrack',
  sensitivity: 0.58,
  quantizeGrid: 0.25,
  detectDrums: true,
  maxPolyphony: 4,
  minNoteMs: 70,
  pitchRange: 'full',
};

const MIN_MIDI = 28; // E1 (41.2 Hz)
const MAX_MIDI = 96; // C7 (2093 Hz)
const MIDI_SPAN = MAX_MIDI - MIN_MIDI + 1;

interface SpectralPeak {
  freq: number;
  amp: number; // whitened log-compressed prominence
  rawMag: number;
}

/**
 * Extract whitened, parabolic-interpolated spectral peaks from a log-magnitude spectrum.
 */
function extractWhitenedPeaks(
  mag: Float32Array,
  sampleRate: number,
  fftSize: number,
  minHz: number,
  maxHz: number,
  maxPeaks = 48,
  minRawMag = 0
): SpectralPeak[] {
  const minBin = Math.max(2, Math.floor((minHz * fftSize) / sampleRate));
  const maxBin = Math.min(mag.length - 2, Math.ceil((maxHz * fftSize) / sampleRate));
  if (maxBin <= minBin + 2) return [];

  // Log-magnitude compression flattens dynamic range so treble harmonics aren't crushed by bass
  const logMag = new Float32Array(maxBin + 2);
  for (let k = Math.max(1, minBin - 1); k <= maxBin + 1; k++) {
    logMag[k] = Math.log1p(mag[k] * 14);
  }

  // Sliding local spectral floor (prefix-sum moving average) for spectral whitening
  const prefix = new Float64Array(maxBin + 3);
  for (let k = 0; k <= maxBin + 1; k++) {
    prefix[k + 1] = prefix[k] + logMag[k];
  }
  const halfFloor = fftSize >= 8192 ? 18 : 10;

  const peaks: SpectralPeak[] = [];
  const binHz = sampleRate / fftSize;

  for (let k = minBin; k <= maxBin; k++) {
    if (mag[k] < minRawMag) continue;
    const c = logMag[k];
    if (c < 0.14) continue;
    const l = logMag[k - 1];
    const r = logMag[k + 1];
    if (c < l || c <= r) continue;

    const fa = Math.max(1, k - halfFloor);
    const fb = Math.min(maxBin + 1, k + halfFloor);
    const localFloor = (prefix[fb + 1] - prefix[fa]) / (fb - fa + 1);
    const prominence = c - localFloor * 0.92;
    if (prominence <= 0.12) continue;

    // 3-point parabolic peak interpolation for sub-Hz pitch accuracy
    const denom = l - 2 * c + r;
    const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / denom)) : 0;
    const freq = (k + delta) * binHz;
    if (freq < minHz || freq > maxHz) continue;

    peaks.push({
      freq,
      amp: prominence,
      rawMag: mag[k] / fftSize,
    });
  }

  if (peaks.length > maxPeaks) {
    peaks.sort((a, b) => b.amp - a.amp);
    peaks.length = maxPeaks;
    peaks.sort((a, b) => a.freq - b.freq);
  }
  return peaks;
}

/**
 * Estimates global A4 tuning deviation in cents (-45..+45) via circular mean of prominent spectral peaks.
 * Fixes flat/sharp vocal recordings, live instruments, or A4=432/444 Hz audio automatically.
 */
function estimateTuningCents(framePeaks: SpectralPeak[][]): number {
  let cosSum = 0;
  let sinSum = 0;
  let totalW = 0;

  // Sample up to ~250 evenly spaced frames for fast estimation
  const step = Math.max(1, Math.floor(framePeaks.length / 250));
  for (let f = 0; f < framePeaks.length; f += step) {
    const peaks = framePeaks[f];
    for (let i = 0; i < peaks.length; i++) {
      const p = peaks[i];
      if (p.freq < 140 || p.freq > 2400 || p.amp < 0.25) continue;
      const midiFloat = 69 + 12 * Math.log2(p.freq / 440);
      const frac = midiFloat - Math.round(midiFloat); // -0.5..+0.5 semitones
      const angle = frac * 2 * Math.PI;
      const w = p.amp * p.amp;
      cosSum += w * Math.cos(angle);
      sinSum += w * Math.sin(angle);
      totalW += w;
    }
  }

  if (totalW < 2) return 0;
  const coherence = Math.hypot(cosSum, sinSum) / totalW;
  // Ignore tuning shift when audio is noisy/inharmonic
  if (coherence < 0.32) return 0;
  const cents = (Math.atan2(sinSum, cosSum) / (2 * Math.PI)) * 100;
  // Snap tiny negligible offsets (< 7 cents) to 0 to preserve standard tuning cleanly
  if (Math.abs(cents) < 7) return 0;
  return Math.round(Math.max(-45, Math.min(45, cents)));
}

/**
 * Binary-search strongest spectral peak matching targetFreq within ±tolRatio (e.g. 0.022 ≈ ±38 cents).
 */
function findMatchingPeakIndex(
  peaks: SpectralPeak[],
  residualAmps: Float32Array,
  targetFreq: number,
  tolRatio: number
): { idx: number; weight: number; distRatio: number } {
  const fLow = targetFreq * (1 - tolRatio);
  const fHigh = targetFreq * (1 + tolRatio);

  let lo = 0;
  let hi = peaks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (peaks[mid].freq < fLow) lo = mid + 1;
    else hi = mid;
  }

  let bestIdx = -1;
  let bestVal = 0;
  let bestDist = tolRatio;
  for (let i = lo; i < peaks.length && peaks[i].freq <= fHigh; i++) {
    const amp = residualAmps[i];
    if (amp <= 0.01) continue;
    const dist = Math.abs(peaks[i].freq - targetFreq) / targetFreq;
    const taper = Math.exp(-0.5 * Math.pow(dist / (tolRatio * 0.52), 2));
    const weighted = amp * taper;
    if (weighted > bestVal) {
      bestVal = weighted;
      bestIdx = i;
      bestDist = dist;
    }
  }
  return { idx: bestIdx, weight: bestVal, distRatio: bestDist };
}

/**
 * Viterbi dynamic-programming monophonic melody contour tracker.
 * Prevents octave jumps and stray accompaniment notes in Melody mode.
 */
function trackViterbiMelody(
  salienceFrames: Float32Array[],
  localThresh: Float32Array
): Float32Array[] {
  const numFrames = salienceFrames.length;
  if (numFrames === 0) return salienceFrames;

  const numStates = MIDI_SPAN + 1; // 0..MIDI_SPAN-1 = pitches, MIDI_SPAN = silence
  const SILENCE = MIDI_SPAN;
  const backPtr = new Int16Array(numFrames * numStates);
  let prevDp = new Float32Array(numStates);
  let currDp = new Float32Array(numStates);

  // Initialize frame 0
  for (let s = 0; s < MIDI_SPAN; s++) {
    const sal = salienceFrames[0][s];
    const regPrior = s + MIN_MIDI >= 52 && s + MIN_MIDI <= 86 ? 1.06 : 0.92;
    prevDp[s] = sal > localThresh[0] ? sal * regPrior : -1.5;
  }
  prevDp[SILENCE] = localThresh[0] * 0.82;

  for (let f = 1; f < numFrames; f++) {
    const frame = salienceFrames[f];
    const thresh = localThresh[f];
    const rowOff = f * numStates;

    // Best silence predecessor
    let bestSilPrev = SILENCE;
    let bestSilScore = prevDp[SILENCE];
    for (let p = 0; p < MIDI_SPAN; p++) {
      const sc = prevDp[p] - thresh * 0.14; // mild exit penalty
      if (sc > bestSilScore) {
        bestSilScore = sc;
        bestSilPrev = p;
      }
    }
    currDp[SILENCE] = bestSilScore + thresh * 0.82;
    backPtr[rowOff + SILENCE] = bestSilPrev;

    // Best predecessor for each pitched state
    // Pre-find top pitch from prev frame to keep transition O(N) fast!
    let prevBestPitch = 0;
    let prevBestVal = prevDp[0];
    for (let p = 1; p < MIDI_SPAN; p++) {
      if (prevDp[p] > prevBestVal) {
        prevBestVal = prevDp[p];
        prevBestPitch = p;
      }
    }

    for (let s = 0; s < MIDI_SPAN; s++) {
      const sal = frame[s];
      if (sal <= thresh * 0.35) {
        currDp[s] = prevDp[SILENCE] - thresh * 2.5;
        backPtr[rowOff + s] = SILENCE;
        continue;
      }

      const midi = MIN_MIDI + s;
      const regPrior = midi >= 52 && midi <= 88 ? 1.06 : midi < 44 ? 0.78 : 0.94;
      const emit = sal * regPrior;

      // Option 1: enter from silence
      let bestPrev = SILENCE;
      let bestScore = prevDp[SILENCE] - thresh * 0.12;

      // Option 2: continue from nearby pitches (±12 semitones)
      const p0 = Math.max(0, s - 12);
      const p1 = Math.min(MIDI_SPAN - 1, s + 12);
      for (let p = p0; p <= p1; p++) {
        const diff = Math.abs(s - p);
        const pen = diff === 0 ? 0 : diff <= 2 ? thresh * 0.06 : thresh * (0.08 + diff * 0.025);
        const sc = prevDp[p] - pen;
        if (sc > bestScore) {
          bestScore = sc;
          bestPrev = p;
        }
      }

      // Option 3: leap from overall previous best pitch
      const leapDiff = Math.abs(s - prevBestPitch);
      const leapScore = prevBestVal - thresh * (0.14 + Math.min(24, leapDiff) * 0.032);
      if (leapScore > bestScore) {
        bestScore = leapScore;
        bestPrev = prevBestPitch;
      }

      currDp[s] = bestScore + emit;
      backPtr[rowOff + s] = bestPrev;
    }

    const tmp = prevDp;
    prevDp = currDp;
    currDp = tmp;
  }

  // Backtrack optimal melody sequence
  const path = new Int16Array(numFrames);
  let bestLast = SILENCE;
  let bestLastScore = prevDp[SILENCE];
  for (let s = 0; s < MIDI_SPAN; s++) {
    if (prevDp[s] > bestLastScore) {
      bestLastScore = prevDp[s];
      bestLast = s;
    }
  }
  path[numFrames - 1] = bestLast;
  for (let f = numFrames - 1; f > 0; f--) {
    path[f - 1] = backPtr[f * numStates + path[f]];
  }

  // Mask salience frames to keep only tracked melody state
  const masked: Float32Array[] = new Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const out = new Float32Array(MIDI_SPAN);
    const st = path[f];
    if (st < MIDI_SPAN) {
      out[st] = salienceFrames[f][st];
    }
    masked[f] = out;
  }
  return masked;
}

/**
 * Merges tiny ±1 semitone vibrato flickers (< 75ms) sandwiched between notes of the same pitch.
 */
function mergeVibratoFlickers(notes: RawDetectedNote[]): RawDetectedNote[] {
  if (notes.length < 3) return notes;
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);
  const dropped = new Uint8Array(sorted.length);

  for (let i = 1; i < sorted.length - 1; i++) {
    const mid = sorted[i];
    if (mid.durationSec > 0.085) continue;

    // Look for surrounding same-pitch notes within small gap
    const prev = sorted[i - 1];
    const next = sorted[i + 1];
    if (
      prev.midi === next.midi &&
      Math.abs(mid.midi - prev.midi) === 1 &&
      mid.startSec - (prev.startSec + prev.durationSec) <= 0.05 &&
      next.startSec - (mid.startSec + mid.durationSec) <= 0.05
    ) {
      prev.durationSec = next.startSec + next.durationSec - prev.startSec;
      prev.velocity = Math.max(prev.velocity, mid.velocity, next.velocity);
      dropped[i] = 1;
      dropped[i + 1] = 1;
    }
  }

  return sorted.filter((_, i) => !dropped[i]);
}

/**
 * Upgraded Multi-Resolution Pure-TypeScript DSP Polyphonic Music Transcription Engine.
 * Features:
 * - Anti-aliased Lanczos-3 resampling + RMS-aware dynamic normalization
 * - Dual-resolution STFT (8192-pt bass/mid + 2048-pt treble/onset)
 * - Log-compressed spectral whitening + parabolic sub-Hz peak picking
 * - Automatic A4 tuning deviation calibration (±45 cents)
 * - Exact-frequency harmonic summation + octave/subharmonic guard + adaptive timbre cancellation
 * - Local sliding-window dynamic normalization (handles quiet verses & loud choruses)
 * - 3-frame temporal median filtering + Viterbi melody tracking + sharp onset re-attack splitting
 * - Shared high-precision sub-frame BPM, HPSS drums, voice separation & original-audio sync
 */
export function transcribeAudioSamples(
  channels: Float32Array[],
  sourceSampleRate: number,
  fileName: string,
  optionsInput: Partial<TranscriptionOptions> = {},
  onProgress?: (p: TranscriptionProgress) => void
): TranscriptionResult {
  const options: TranscriptionOptions = {
    ...DEFAULT_TRANSCRIPTION_OPTIONS,
    ...optionsInput,
    engine: 'dsp',
  };

  onProgress?.({ stage: 'resample', progress: 8, detail: '正在抗混叠重采样与动态响度归一化...' });

  // 原曲音色画像（立体声原始采样上统计，保留真实宽度信息）
  const toneProfile = analyzeSourceTone(channels, sourceSampleRate);

  const sampleRate = 22050;
  const samples = downmixAndResample(channels, sourceSampleRate, sampleRate, 240);

  onProgress?.({ stage: 'features', progress: 22, detail: '正在分析多频段起音包络、BPM 与打击乐 HPSS...' });
  const features = computeSharedAudioFeatures(samples, sampleRate);

  const hopSize = 512;
  const hopSec = hopSize / sampleRate;
  const numFrames = Math.max(1, Math.floor(samples.length / hopSize) + 1);

  // Dual-Resolution STFT:
  // Long 8192-pt FFT (2.69 Hz/bin) for crisp bass/mid resolution (38..1650 Hz)
  // Short 2048-pt FFT (10.77 Hz/bin) for crisp treble timing & upper harmonics (1200..6800 Hz)
  const longFft = 8192;
  const halfLong = longFft >> 1;
  const longWin = getHannWindow(longFft);
  const longMaxBin = Math.min(halfLong, Math.ceil((1750 * longFft) / sampleRate));

  const shortFft = 2048;
  const halfShort = shortFft >> 1;
  const shortWin = getHannWindow(shortFft);
  const shortMaxBin = Math.min(halfShort, Math.ceil((6900 * shortFft) / sampleRate));

  onProgress?.({
    stage: 'stft',
    progress: 40,
    detail: `正在执行双分辨率频谱白化与峰值插值 (${numFrames} 帧)...`,
  });

  const reLong = new Float32Array(longFft);
  const imLong = new Float32Array(longFft);
  const reShort = new Float32Array(shortFft);
  const imShort = new Float32Array(shortFft);

  const longMags: Float32Array[] = new Array(numFrames);
  const shortMags: Float32Array[] = new Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const center = f * hopSize;

    // Long window (bass/mid)
    const startL = center - halfLong;
    for (let i = 0; i < longFft; i++) {
      const idx = startL + i;
      reLong[i] = idx >= 0 && idx < samples.length ? samples[idx] * longWin[i] : 0;
      imLong[i] = 0;
    }
    fftRadix2(reLong, imLong);
    const lMag = new Float32Array(longMaxBin);
    for (let k = 1; k < longMaxBin; k++) {
      lMag[k] = Math.hypot(reLong[k], imLong[k]);
    }
    longMags[f] = lMag;

    // Short window (highs & crisp transients)
    const startS = center - halfShort;
    for (let i = 0; i < shortFft; i++) {
      const idx = startS + i;
      reShort[i] = idx >= 0 && idx < samples.length ? samples[idx] * shortWin[i] : 0;
      imShort[i] = 0;
    }
    fftRadix2(reShort, imShort);
    const sMag = new Float32Array(shortMaxBin);
    for (let k = 1; k < shortMaxBin; k++) {
      sMag[k] = Math.hypot(reShort[k], imShort[k]);
    }
    shortMags[f] = sMag;
  }

  // Light 5-point temporal harmonic emphasis + merged peak extraction per frame
  const framePeaks: SpectralPeak[][] = new Array(numFrames);
  const rawPitchFrames: Float32Array[] = new Array(numFrames);
  const temp5 = new Array<number>(5);

  for (let f = 0; f < numFrames; f++) {
    // 5-point horizontal median blended with current frame preserves crisp attacks while suppressing percussive noise
    const harmLong = new Float32Array(longMaxBin);
    const t0 = Math.max(0, f - 2);
    const t1 = Math.min(numFrames - 1, f + 2);
    for (let k = 1; k < longMaxBin; k++) {
      let c = 0;
      for (let tf = t0; tf <= t1; tf++) temp5[c++] = longMags[tf][k];
      const med = medianSmall(temp5, c);
      harmLong[k] = med * 0.65 + longMags[f][k] * 0.35;
    }

    const harmShort = new Float32Array(shortMaxBin);
    for (let k = 1; k < shortMaxBin; k++) {
      let c = 0;
      for (let tf = t0; tf <= t1; tf++) temp5[c++] = shortMags[tf][k];
      const med = medianSmall(temp5, c);
      harmShort[k] = med * 0.58 + shortMags[f][k] * 0.42;
    }

    // Compute FFT-size-normalized max magnitude so spectral whitening cannot inflate -30 dB rumble into phantom notes
    let frameNormMax = 0;
    for (let k = 2; k < longMaxBin; k++) {
      const nm = harmLong[k] / longFft;
      if (nm > frameNormMax) frameNormMax = nm;
    }
    for (let k = 2; k < shortMaxBin; k++) {
      const nm = harmShort[k] / shortFft;
      if (nm > frameNormMax) frameNormMax = nm;
    }
    const lowMinRaw = frameNormMax * longFft * 0.048;
    const hiMinRaw = frameNormMax * shortFft * 0.048;

    // Low/mid peaks from 8192-pt FFT (38..1450 Hz), upper peaks from 2048-pt FFT (1450..6600 Hz)
    const lowPeaks = extractWhitenedPeaks(harmLong, sampleRate, longFft, 38, 1450, 34, lowMinRaw);
    const hiPeaks = extractWhitenedPeaks(harmShort, sampleRate, shortFft, 1450, 6600, 22, hiMinRaw);
    const merged = [...lowPeaks, ...hiPeaks];
    merged.sort((a, b) => a.freq - b.freq);
    framePeaks[f] = merged;

    // Un-smoothed short-window fundamental energy per MIDI pitch for sharp repeated-note re-attack detection
    const rawPitch = new Float32Array(MIDI_SPAN);
    const sCur = shortMags[f];
    const lCur = longMags[f];
    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      const m = MIN_MIDI + idx;
      const freq = midiToFreq(m);
      if (freq < 260) {
        const b = Math.min(longMaxBin - 1, Math.max(1, Math.round((freq * longFft) / sampleRate)));
        rawPitch[idx] = Math.max(lCur[b - 1] ?? 0, lCur[b], lCur[b + 1] ?? 0);
      } else {
        const b = Math.min(shortMaxBin - 1, Math.max(1, Math.round((freq * shortFft) / sampleRate)));
        rawPitch[idx] = Math.max(sCur[b - 1] ?? 0, sCur[b], sCur[b + 1] ?? 0);
      }
    }
    rawPitchFrames[f] = rawPitch;
  }

  // Global tuning deviation calibration (±45 cents)
  const tuningOffsetCents = estimateTuningCents(framePeaks);
  const tuningScale = Math.pow(2, tuningOffsetCents / 1200);

  onProgress?.({
    stage: 'pitch',
    progress: 64,
    detail:
      tuningOffsetCents !== 0
        ? `已校准音准偏移 (${tuningOffsetCents > 0 ? '+' : ''}${tuningOffsetCents} 音分)，正在精确谐波多音追踪...`
        : '正在执行精确频率谐波梳多音高追踪...',
  });

  // Precompute calibrated candidate fundamental frequencies
  const candFreq = new Float64Array(MIDI_SPAN);
  for (let idx = 0; idx < MIDI_SPAN; idx++) {
    candFreq[idx] = midiToFreq(MIN_MIDI + idx) * tuningScale;
  }

  const MAX_HARMONICS = 8;
  const HARM_WEIGHTS = [1.0, 0.72, 0.56, 0.44, 0.35, 0.28, 0.22, 0.17];
  const maxPoly = options.mode === 'melody' ? 2 : Math.max(1, Math.min(6, options.maxPolyphony));

  const pitchSalienceFrames: Float32Array[] = new Array(numFrames);
  const frameTopSalience = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const peaks = framePeaks[f];
    const activeSalience = new Float32Array(MIDI_SPAN);
    if (peaks.length === 0) {
      pitchSalienceFrames[f] = activeSalience;
      continue;
    }

    const residualAmps = new Float32Array(peaks.length);
    let maxPeakAmp = 0;
    let maxPeakRawMag = 0;
    for (let i = 0; i < peaks.length; i++) {
      residualAmps[i] = peaks[i].amp;
      if (peaks[i].amp > maxPeakAmp) maxPeakAmp = peaks[i].amp;
      if (peaks[i].rawMag > maxPeakRawMag) maxPeakRawMag = peaks[i].rawMag;
    }

    if (maxPeakAmp < 0.22) {
      pitchSalienceFrames[f] = activeSalience;
      continue;
    }

    const picked = new Set<number>();

    for (let voice = 0; voice < maxPoly; voice++) {
      let bestIdx = -1;
      let bestScore = 0;
      let bestMatches: number[] = [];

      for (let idx = 0; idx < MIDI_SPAN; idx++) {
        if (picked.has(idx)) continue;
        const midi = MIN_MIDI + idx;
        const f0 = candFreq[idx];

        let score = 0;
        let oddEnergy = 0;
        let evenEnergy = 0;
        let hitCount = 0;
        let f1Weight = 0;
        let f1RawMag = 0;
        const matchedIdx: number[] = [];

        for (let h = 1; h <= MAX_HARMONICS; h++) {
          const hf = f0 * h;
          if (hf > 6550) break;
          // Slightly tighter tolerance on higher harmonics to reject unrelated neighbors
          const tol = h === 1 ? 0.023 : h <= 3 ? 0.021 : 0.018;
          const m = findMatchingPeakIndex(peaks, residualAmps, hf, tol);
          if (m.idx >= 0 && m.weight > 0.04) {
            const contrib = m.weight * HARM_WEIGHTS[h - 1];
            score += contrib;
            hitCount++;
            if (h === 1) {
              f1Weight = m.weight;
              f1RawMag = peaks[m.idx].rawMag;
            }
            if (h % 2 === 1) oddEnergy += contrib;
            else evenEnergy += contrib;
            matchedIdx.push(m.idx);
          } else {
            matchedIdx.push(-1);
          }
        }

        const has2nd = matchedIdx.length >= 2 && matchedIdx[1] >= 0;
        const has3rd = matchedIdx.length >= 3 && matchedIdx[2] >= 0;

        // Strict fundamental presence guard: allow missing fundamental ONLY for very deep bass < A2
        // that clearly has BOTH its 2nd and 3rd harmonics (preventing high notes from creating subharmonic bass ghosts!)
        const allowMissingFund = midi < 45 && has2nd && has3rd && hitCount >= 3 && oddEnergy > 0.3;
        if (f1Weight < maxPeakAmp * 0.16 && !allowMissingFund) continue;
        if (!allowMissingFund && f1RawMag < maxPeakRawMag * 0.055) continue;

        // Prevent pure subharmonic ghosts (e.g. C#4 matching only 3rd harmonic = G#5) when f0 is weak & h2 is absent
        if (!has2nd && hitCount >= 2 && f1Weight < maxPeakAmp * 0.35 && midi < 72) {
          score *= 0.4;
        }

        // Subharmonic / octave-too-low rejection: real notes carry odd harmonics (1, 3, 5...)
        if (evenEnergy > 0 && oddEnergy < evenEnergy * 0.45) {
          score *= 0.3;
        }
        // Extra guard if octave above (m+12) has a much stronger peak and m lacks a 3rd harmonic
        if (!has3rd && has2nd) {
          const h2Amp = residualAmps[matchedIdx[1]];
          if (h2Amp > f1Weight * 2.0) {
            score *= 0.38;
          }
        }

        // Harmonic consistency boost (genuine musical tones align multiple harmonics cleanly)
        if (hitCount >= 3) score *= 1.12;
        else if (hitCount === 1 && midi < 72) score *= 0.68;

        // Mild perceptual register prior (C2..C6)
        if (midi < 36) score *= 0.86;
        if (midi > 88) score *= 0.88;

        if (score > bestScore) {
          bestScore = score;
          bestIdx = idx;
          bestMatches = matchedIdx;
        }
      }

      const voiceMinFloor =
        voice === 0
          ? Math.max(0.32, maxPeakAmp * 0.38)
          : Math.max(0.28, maxPeakAmp * (0.48 - options.sensitivity * 0.24));

      if (bestIdx < 0 || bestScore < voiceMinFloor) break;

      picked.add(bestIdx);
      activeSalience[bestIdx] = bestScore;
      if (bestScore > frameTopSalience[f]) frameTopSalience[f] = bestScore;

      // Adaptive timbre-aware harmonic cancellation from residual peak pool
      const f1Idx = bestMatches[0] ?? -1;
      const f1Amp = f1Idx >= 0 ? residualAmps[f1Idx] : maxPeakAmp * 0.5;
      for (let h = 0; h < bestMatches.length; h++) {
        const pIdx = bestMatches[h];
        if (pIdx < 0) continue;
        if (h === 0) {
          residualAmps[pIdx] = 0;
        } else {
          // Attenuate harmonic proportionally to both expected overtone envelope & observed peak
          const expectedSub = f1Amp * (0.9 / Math.pow(h + 1, 0.52));
          const adaptiveSub = Math.max(expectedSub, residualAmps[pIdx] * (h <= 2 ? 0.84 : 0.72));
          residualAmps[pIdx] = Math.max(0, residualAmps[pIdx] - adaptiveSub);
        }
      }
    }

    pitchSalienceFrames[f] = activeSalience;
  }

  onProgress?.({ stage: 'segment', progress: 82, detail: '正在动态阈值归一化、连贯旋律追踪与智能分轨...' });

  // 3-frame temporal median smoothing eliminates isolated 1-frame pitch spikes while keeping sharp note starts
  const smoothedSalience: Float32Array[] = new Array(numFrames);
  const t3 = [0, 0, 0];
  for (let f = 0; f < numFrames; f++) {
    const out = new Float32Array(MIDI_SPAN);
    const prev = pitchSalienceFrames[Math.max(0, f - 1)];
    const curr = pitchSalienceFrames[f];
    const next = pitchSalienceFrames[Math.min(numFrames - 1, f + 1)];
    for (let idx = 0; idx < MIDI_SPAN; idx++) {
      // Preserve sharp attacks when current frame has strong onset flux
      t3[0] = prev[idx];
      t3[1] = curr[idx];
      t3[2] = next[idx];
      const med = medianSmall(t3, 3);
      out[idx] = curr[idx] > 0 && (med > 0 || next[idx] > 0) ? Math.max(med, curr[idx] * 0.68) : 0;
    }
    smoothedSalience[f] = out;
  }

  // Compute robust 95th percentile global salience + local ±2.5s dynamic reference
  const nonZeroTops: number[] = [];
  for (let f = 0; f < numFrames; f++) {
    if (frameTopSalience[f] > 0.05) nonZeroTops.push(frameTopSalience[f]);
  }
  nonZeroTops.sort((a, b) => a - b);
  const globalP95 =
    nonZeroTops.length > 0
      ? nonZeroTops[Math.min(nonZeroTops.length - 1, Math.floor(nonZeroTops.length * 0.95))]
      : 1.0;

  const localWindowHalf = Math.max(16, Math.round(2.4 / hopSec));
  const localOnsetThresh = new Float32Array(numFrames);
  const threshMult = 0.4 - options.sensitivity * 0.31; // sensitivity 0.9 -> 0.12, 0.2 -> 0.34
  const absNoiseFloor = Math.max(0.22, globalP95 * 0.075);

  for (let f = 0; f < numFrames; f++) {
    const a = Math.max(0, f - localWindowHalf);
    const b = Math.min(numFrames - 1, f + localWindowHalf);
    let localMax = 0;
    for (let j = a; j <= b; j++) {
      if (frameTopSalience[j] > localMax) localMax = frameTopSalience[j];
    }
    const blendedRef = Math.max(absNoiseFloor * 2.5, localMax * 0.68 + globalP95 * 0.32);
    localOnsetThresh[f] = Math.max(absNoiseFloor, blendedRef * threshMult);
  }

  // In Melody mode, apply Viterbi dynamic programming pitch-contour tracking!
  const finalSalience =
    options.mode === 'melody'
      ? trackViterbiMelody(smoothedSalience, localOnsetThresh)
      : smoothedSalience;

  const minNoteFrames = Math.max(2, Math.round((options.minNoteMs / 1000) / hopSec));

  // Align high-res 11.6ms onsetEnv onto 23.2ms frames for crisp repeated-note re-articulation detection
  const frameOnsetFlux = new Float32Array(numFrames);
  let meanFlux = 0;
  for (let f = 0; f < numFrames; f++) {
    const oIdx = Math.min(features.onsetEnv.length - 1, Math.round((f * hopSec) / features.onsetHopSec));
    const v = Math.max(
      features.onsetEnv[Math.max(0, oIdx - 1)] ?? 0,
      features.onsetEnv[oIdx] ?? 0,
      features.onsetEnv[Math.min(features.onsetEnv.length - 1, oIdx + 1)] ?? 0
    );
    frameOnsetFlux[f] = v;
    meanFlux += v;
  }
  meanFlux /= Math.max(1, numFrames);
  const retriggerFluxThresh = meanFlux * (1.28 - options.sensitivity * 0.45);

  const rawNotes: RawDetectedNote[] = [];

  for (let idx = 0; idx < MIDI_SPAN; idx++) {
    const midi = MIN_MIDI + idx;
    let inNote = false;
    let startF = 0;
    let gapFrames = 0;
    let peakSal = 0;
    let rawPeak = 0;
    let rawMin = Infinity;
    let salSum = 0;
    let centSum = 0;
    let count = 0;
    let first2Sal = 0;
    let noteRef = globalP95;

    const closeNote = (endF: number) => {
      const len = endF - startF;
      const startThresh = localOnsetThresh[Math.min(numFrames - 1, startF)];
      if (len >= minNoteFrames && peakSal >= startThresh) {
        const avgSal = salSum / Math.max(1, count);
        const attackSharpness = Math.min(1, first2Sal / Math.max(1e-5, peakSal * 1.35));
        rawNotes.push({
          midi,
          startSec: startF * hopSec,
          durationSec: len * hopSec,
          velocity: Math.max(0.24, Math.min(0.96, Math.pow(Math.min(1.2, peakSal / Math.max(0.2, noteRef)), 0.55))),
          avgCentroidHz: centSum / Math.max(1, count),
          attackSharpness: avgSal > 0 ? attackSharpness : 0.5,
        });
      }
      inNote = false;
      gapFrames = 0;
      peakSal = 0;
      rawPeak = 0;
      rawMin = Infinity;
      salSum = 0;
      centSum = 0;
      count = 0;
      first2Sal = 0;
    };

    for (let f = 0; f < numFrames; f++) {
      const sal = finalSalience[f][idx];
      const rawE = rawPitchFrames[f][idx];
      const onThresh = localOnsetThresh[f];
      const susThresh = onThresh * 0.44;
      const centIdx = Math.min(features.frameCentroids.length - 1, f);
      const centVal = features.frameCentroids[centIdx] ?? 1000;

      if (!inNote) {
        if (sal >= onThresh) {
          inNote = true;
          startF = f;
          gapFrames = 0;
          peakSal = sal;
          rawPeak = rawE;
          rawMin = rawE;
          salSum = sal;
          centSum = centVal;
          count = 1;
          first2Sal = sal;
          noteRef = Math.max(globalP95 * 0.55, frameTopSalience[f]);
        }
      } else {
        const localFlux = Math.max(
          frameOnsetFlux[f] ?? 0,
          frameOnsetFlux[f - 1] ?? 0,
          frameOnsetFlux[f - 2] ?? 0
        );
        const hadDecay = rawMin < rawPeak * 0.7;
        const isReAttack =
          f > startF + Math.max(minNoteFrames + 1, 5) &&
          hadDecay &&
          rawE > rawMin * 1.34 &&
          sal >= onThresh * 0.9 &&
          localFlux > retriggerFluxThresh;

        if (isReAttack) {
          closeNote(f);
          inNote = true;
          startF = f;
          gapFrames = 0;
          peakSal = sal;
          rawPeak = rawE;
          rawMin = rawE;
          salSum = sal;
          centSum = centVal;
          count = 1;
          first2Sal = sal;
          noteRef = Math.max(globalP95 * 0.55, frameTopSalience[f]);
        } else if (sal >= susThresh) {
          gapFrames = 0;
          if (sal > peakSal) peakSal = sal;
          if (rawE > rawPeak) {
            rawPeak = rawE;
            rawMin = rawE;
          } else if (rawE < rawMin) {
            rawMin = rawE;
          }
          salSum += sal;
          centSum += centVal;
          count++;
          if (count === 2) first2Sal = Math.max(first2Sal, sal);
        } else {
          gapFrames++;
          if (gapFrames > 2) {
            closeNote(f - gapFrames + 1);
          }
        }
      }
    }

    if (inNote) {
      closeNote(numFrames - gapFrames);
    }
  }

  const stabilizedNotes = mergeVibratoFlickers(rawNotes);
  const result = buildTranscribedProject(stabilizedNotes, features, fileName, options, {
    engineUsed: 'dsp',
    tuningOffsetCents,
    toneProfile,
  });

  onProgress?.({
    stage: 'done',
    progress: 100,
    detail: `DSP 增强扒谱完成：识别 ${result.meta.totalNotes} 音符 · ${result.meta.detectedBpm} BPM`,
  });

  return result;
}

import {
  InstrumentId,
  KeySignature,
  NoteEvent,
  ScoreProject,
  Track,
  TranscriptionOptions,
  TranscriptionResult,
} from '../types/music';
import { createId, midiToFreq } from '../utils/musicTheory';
import { computeWaveformPeaks, downmixAndResample, fftRadix2, getHannWindow } from './fft';
import { refineNotes } from './noteRefinement';

export interface TranscriptionProgress {
  stage: string;
  progress: number; // 0..100
  detail: string;
}

export const DEFAULT_TRANSCRIPTION_OPTIONS: TranscriptionOptions = {
  mode: 'multitrack',
  sensitivity: 0.58,
  quantizeGrid: 0.25,
  detectDrums: true,
  maxPolyphony: 4,
  minNoteMs: 75,
};

// Krumhansl-Schmuckler pitch-class key profiles
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MIN_MIDI = 28; // E1 (41.2 Hz)
const MAX_MIDI = 96; // C7 (2093 Hz)
const MIDI_SPAN = MAX_MIDI - MIN_MIDI + 1;

function medianSmall(arr: number[], len: number): number {
  // Insertion sort on tiny arrays (len <= 11) is blazing fast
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

function estimateKeyFromNotes(notes: { midi: number; durationSec: number; velocity: number }[]): KeySignature {
  if (notes.length === 0) return { tonic: 0, mode: 'major' };
  const chroma = new Float64Array(12);
  for (const n of notes) {
    const pc = ((Math.round(n.midi) % 12) + 12) % 12;
    chroma[pc] += Math.max(0.05, n.durationSec) * (0.4 + n.velocity);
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

function estimateTempoBpm(onsetEnv: Float32Array, hopSec: number): { bpm: number; phaseSec: number } {
  const n = onsetEnv.length;
  if (n < 32) return { bpm: 110, phaseSec: 0 };

  // Remove local mean so autocorrelation reflects rhythm pulses cleanly
  const centered = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += onsetEnv[i];
  mean /= n;
  for (let i = 0; i < n; i++) centered[i] = Math.max(0, onsetEnv[i] - mean * 0.65);

  const minBpm = 62;
  const maxBpm = 178;
  const minLag = Math.max(4, Math.floor(60 / (maxBpm * hopSec)));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(60 / (minBpm * hopSec)));

  let bestScore = -1;
  let bestLag = Math.round(60 / (110 * hopSec));

  for (let lag = minLag; lag <= maxLag; lag++) {
    let ac = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      ac += centered[i] * centered[i + lag];
    }
    // Also add subtle harmonic reinforcement at 2*lag (two-beat measure pulse)
    if (lag * 2 < n) {
      let ac2 = 0;
      const limit2 = n - lag * 2;
      for (let i = 0; i < limit2; i++) {
        ac2 += centered[i] * centered[i + lag * 2];
      }
      ac += 0.35 * (ac2 / Math.max(1, limit2)) * limit;
    }

    const bpm = 60 / (lag * hopSec);
    // Log-normal perceptual tempo prior centered at 112 BPM
    const tempoPrior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 112) / 0.62, 2));
    const score = (ac / Math.max(1, limit)) * tempoPrior;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  let bpm = Math.round(60 / (bestLag * hopSec));
  bpm = Math.max(60, Math.min(180, bpm));

  // Estimate phase offset (downbeat alignment) by testing grid offsets modulo bestLag
  let bestPhaseFrame = 0;
  let bestPhaseEnergy = -1;
  for (let phase = 0; phase < bestLag; phase++) {
    let sum = 0;
    for (let f = phase; f < n; f += bestLag) {
      sum += centered[f];
    }
    if (sum > bestPhaseEnergy) {
      bestPhaseEnergy = sum;
      bestPhaseFrame = phase;
    }
  }

  // Keep beat 0 anchored close to first real musical onset so playback starts immediately
  const firstOnset = centered.findIndex((v) => v > mean * 1.4);
  const phaseSec = firstOnset >= 0 ? Math.min(firstOnset, bestPhaseFrame) * hopSec : 0;

  return { bpm, phaseSec };
}

interface RawDetectedNote {
  midi: number;
  startSec: number;
  durationSec: number;
  velocity: number;
  avgCentroidHz: number;
  attackSharpness: number;
}

function quantizeNotesToBeats(
  rawNotes: RawDetectedNote[],
  bpm: number,
  phaseSec: number,
  grid: 0 | 0.25 | 0.5,
  maxPolyphony = 4
): NoteEvent[] {
  const secPerBeat = 60 / bpm;
  const out: NoteEvent[] = [];

  for (const r of rawNotes) {
    let startBeat = Math.max(0, (r.startSec - phaseSec) / secPerBeat);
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
      midi: r.midi,
      startBeat,
      durationBeats: Math.min(16, durBeats),
      velocity: Math.max(0.18, Math.min(0.96, r.velocity)),
    });
  }

  // Deduplicate simultaneous identical MIDI notes that snapped onto the same beat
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

  // 多声部精修：只限制同一时刻的叠音数量，保留同音再起音与短音符
  return refineNotes(deduped, {
    maxPolyphony: Math.max(8, maxPolyphony),
    maxGapBeats: 0,
    minDurationBeats: 0,
    grid: 0,
  });
}

function guessLeadInstrument(
  notes: RawDetectedNote[],
  key: KeySignature,
  percussiveRatio: number
): { instrument: InstrumentId; reason: string } {
  if (notes.length === 0) {
    return { instrument: 'grand_piano', reason: '默认音乐会三角钢琴' };
  }

  let avgMidi = 0;
  let avgCentroid = 0;
  let avgAttack = 0;
  let pentatonicHits = 0;

  const majorTonic = key.mode === 'major' ? key.tonic : (key.tonic + 3) % 12;
  const pentatonicSet = new Set([0, 2, 4, 7, 9]);

  for (const n of notes) {
    avgMidi += n.midi;
    avgCentroid += n.avgCentroidHz;
    avgAttack += n.attackSharpness;
    const rel = ((Math.round(n.midi) - majorTonic) % 12 + 12) % 12;
    if (pentatonicSet.has(rel)) pentatonicHits++;
  }
  avgMidi /= notes.length;
  avgCentroid /= notes.length;
  avgAttack /= notes.length;
  const pentatonicRatio = pentatonicHits / notes.length;

  if (avgMidi < 50) {
    return { instrument: 'cello', reason: '低音区主线特征，推荐大提琴' };
  }
  if (pentatonicRatio >= 0.88 && notes.length >= 8) {
    if (avgAttack > 0.52) {
      return { instrument: 'guzheng', reason: '五声音阶占比极高且起音清脆，推荐古筝' };
    }
    return { instrument: 'dizi', reason: '五声音阶连贯旋律特征，推荐江南竹笛' };
  }
  if (avgAttack < 0.34 && avgCentroid > 1300) {
    return { instrument: 'violin', reason: '起音柔缓且泛音丰富，推荐小提琴' };
  }
  if (avgAttack < 0.34 && avgCentroid <= 1300) {
    return { instrument: 'flute', reason: '音色纯净连贯，推荐交响长笛' };
  }
  if (percussiveRatio > 0.28 && avgAttack > 0.56) {
    return { instrument: 'acoustic_guitar', reason: '拨弦起音颗粒感明显，推荐原声木吉他' };
  }
  return { instrument: 'grand_piano', reason: '宽广音域与均衡瞬态，推荐音乐会三角钢琴' };
}

/**
 * Core pure-TypeScript DSP polyphonic music transcription engine.
 * Works identically inside a Web Worker or in Node/Vitest for automated verification.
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
  };

  onProgress?.({ stage: 'resample', progress: 8, detail: '正在混音与重采样至 22.05 kHz...' });

  const sampleRate = 22050;
  const samples = downmixAndResample(channels, sourceSampleRate, sampleRate, 120);
  const durationSeconds = samples.length / sampleRate;
  const waveformPeaks = computeWaveformPeaks(samples, 160);

  const fftSize = 4096;
  const halfFft = fftSize >> 1;
  const hopSize = 512;
  const hopSec = hopSize / sampleRate;
  const maxBin = Math.min(fftSize >> 1, Math.ceil((5600 * fftSize) / sampleRate));
  // Center-aligned STFT (pad halfFft zeros before/after) so frame f corresponds exactly to time f * hopSec
  const numFrames = Math.max(1, Math.floor(samples.length / hopSize) + 1);
  const window = getHannWindow(fftSize);

  onProgress?.({ stage: 'stft', progress: 22, detail: `正在计算多分辨率频谱 (${numFrames} 帧)...` });

  // Compute STFT magnitude spectrogram
  const magFrames: Float32Array[] = new Array(numFrames);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize - halfFft;
    for (let i = 0; i < fftSize; i++) {
      const sIdx = start + i;
      const sample = sIdx >= 0 && sIdx < samples.length ? samples[sIdx] : 0;
      re[i] = sample * window[i];
      im[i] = 0;
    }
    fftRadix2(re, im);
    const mag = new Float32Array(maxBin);
    for (let k = 1; k < maxBin; k++) {
      mag[k] = Math.hypot(re[k], im[k]);
    }
    magFrames[f] = mag;
  }

  onProgress?.({ stage: 'hpss', progress: 42, detail: '正在执行谐波 / 打击乐源分离 (HPSS)...' });

  // Lightweight Harmonic-Percussive Source Separation via 7-point median filter
  const harmFrames: Float32Array[] = new Array(numFrames);
  const percFrames: Float32Array[] = new Array(numFrames);
  const tempBuf = new Array<number>(9);
  const halfWin = 3;

  let totalHarmEnergy = 0;
  let totalPercEnergy = 0;

  for (let f = 0; f < numFrames; f++) {
    const mag = magFrames[f];
    const harm = new Float32Array(maxBin);
    const perc = new Float32Array(maxBin);

    for (let k = 1; k < maxBin; k++) {
      // Horizontal (time) median -> Harmonic
      let cT = 0;
      const t0 = Math.max(0, f - halfWin);
      const t1 = Math.min(numFrames - 1, f + halfWin);
      for (let tf = t0; tf <= t1; tf++) {
        tempBuf[cT++] = magFrames[tf][k];
      }
      const hEst = medianSmall(tempBuf, cT);

      // Vertical (frequency) median -> Percussive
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
      harm[k] = hVal;
      perc[k] = pVal;
      totalHarmEnergy += hVal;
      totalPercEnergy += pVal;
    }

    harmFrames[f] = harm;
    percFrames[f] = perc;
  }

  const percussiveRatio = totalPercEnergy / Math.max(1e-6, totalHarmEnergy + totalPercEnergy);

  // Build compact visual spectrogram preview (120 time cols x 32 log-freq rows)
  const specCols = 120;
  const specRows = 32;
  const spectrogramPreview: number[][] = [];
  let maxSpecCell = 1e-5;
  for (let col = 0; col < specCols; col++) {
    const fIdx = Math.min(numFrames - 1, Math.floor((col / specCols) * numFrames));
    const mag = magFrames[fIdx];
    const column = new Array<number>(specRows).fill(0);
    for (let row = 0; row < specRows; row++) {
      const midiA = 36 + (row / specRows) * 56;
      const midiB = 36 + ((row + 1) / specRows) * 56;
      const binA = Math.max(1, Math.floor((midiToFreq(midiA) * fftSize) / sampleRate));
      const binB = Math.min(maxBin - 1, Math.ceil((midiToFreq(midiB) * fftSize) / sampleRate));
      let peak = 0;
      for (let b = binA; b <= binB; b++) {
        if (mag[b] > peak) peak = mag[b];
      }
      const logVal = Math.log1p(peak * 0.45);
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

  onProgress?.({ stage: 'tempo', progress: 56, detail: '正在检测节拍脉冲与 BPM 速度...' });

  // Compute onset strength envelope (positive log spectral flux)
  const onsetEnv = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const prev = magFrames[f - 1];
    const curr = magFrames[f];
    let flux = 0;
    for (let k = 2; k < maxBin; k++) {
      const diff = Math.log1p(curr[k] * 4) - Math.log1p(prev[k] * 4);
      if (diff > 0) flux += diff;
    }
    onsetEnv[f] = flux;
  }

  const tempoEst = estimateTempoBpm(onsetEnv, hopSec);
  const detectedBpm = options.bpmOverride ?? tempoEst.bpm;

  onProgress?.({ stage: 'pitch', progress: 70, detail: '正在进行迭代谐波梳多音高追踪...' });

  // Precompute FFT bin ranges for every MIDI pitch from MIN_MIDI..108
  const EXT_MAX_MIDI = 108;
  const binLow = new Int32Array(EXT_MAX_MIDI + 1);
  const binHigh = new Int32Array(EXT_MAX_MIDI + 1);
  for (let m = MIN_MIDI; m <= EXT_MAX_MIDI; m++) {
    const fLow = midiToFreq(m - 0.36);
    const fHigh = midiToFreq(m + 0.36);
    binLow[m] = Math.max(1, Math.floor((fLow * fftSize) / sampleRate));
    binHigh[m] = Math.min(maxBin - 1, Math.ceil((fHigh * fftSize) / sampleRate));
  }

  // Semitone harmonic offsets for k = 1..6 harmonics
  const HARMONIC_OFFSETS = [0, 12, 19, 24, 28, 31];
  const HARMONIC_WEIGHTS = [1.0, 0.56, 0.38, 0.27, 0.19, 0.14];

  const maxPoly = options.mode === 'melody' ? 1 : Math.max(1, Math.min(5, options.maxPolyphony));
  const pitchSalienceFrames: Float32Array[] = new Array(numFrames);
  const rawPitchFrames: Float32Array[] = new Array(numFrames);
  const frameCentroids = new Float32Array(numFrames);
  let globalMaxSalience = 1e-6;

  for (let f = 0; f < numFrames; f++) {
    // Combine mostly harmonic spectrum with a small amount of raw spectrum so fast plucked notes retain crisp onset
    const hMag = harmFrames[f];
    const rMag = magFrames[f];
    const noteEnergy = new Float32Array(EXT_MAX_MIDI + 1);
    const rawPitch = new Float32Array(MIDI_SPAN);

    let centNum = 0;
    let centDen = 0;
    for (let k = 2; k < maxBin; k++) {
      const v = hMag[k] * 0.8 + rMag[k] * 0.2;
      centNum += v * ((k * sampleRate) / fftSize);
      centDen += v;
    }
    frameCentroids[f] = centDen > 1e-6 ? centNum / centDen : 1000;

    let frameMaxBinEnergy = 0;
    for (let m = MIN_MIDI; m <= EXT_MAX_MIDI; m++) {
      let peak = 0;
      let rawPeakVal = 0;
      const b0 = binLow[m];
      const b1 = binHigh[m];
      for (let b = b0; b <= b1; b++) {
        const val = hMag[b] * 0.82 + rMag[b] * 0.18;
        if (val > peak) peak = val;
        if (rMag[b] > rawPeakVal) rawPeakVal = rMag[b];
      }
      noteEnergy[m] = peak;
      if (m <= MAX_MIDI) rawPitch[m - MIN_MIDI] = rawPeakVal;
      if (peak > frameMaxBinEnergy) frameMaxBinEnergy = peak;
    }
    rawPitchFrames[f] = rawPitch;

    const activeSalience = new Float32Array(MIDI_SPAN);
    if (frameMaxBinEnergy < 0.08) {
      pitchSalienceFrames[f] = activeSalience;
      continue;
    }

    // Iterative matching-pursuit harmonic comb pitch extraction
    const residual = noteEnergy.slice();
    const picked: number[] = [];

    for (let voice = 0; voice < maxPoly; voice++) {
      let bestMidi = -1;
      let bestScore = 0;

      for (let m = MIN_MIDI; m <= MAX_MIDI; m++) {
        if (picked.includes(m)) continue;
        const f0 = residual[m];
        // Strict fundamental presence guard prevents subharmonic (octave-too-low) phantoms
        if (f0 < frameMaxBinEnergy * 0.14) continue;

        let score = 0;
        let harmonicHits = 0;
        for (let h = 0; h < HARMONIC_OFFSETS.length; h++) {
          const hm = m + HARMONIC_OFFSETS[h];
          if (hm > EXT_MAX_MIDI) break;
          const e = residual[hm];
          score += e * HARMONIC_WEIGHTS[h];
          if (h > 0 && e > f0 * 0.12) harmonicHits++;
        }

        // Prevent mistaking a pure 2nd harmonic for a sub-octave when octave above is way stronger
        const octaveAbove = m + 12 <= EXT_MAX_MIDI ? residual[m + 12] : 0;
        if (octaveAbove > f0 * 3.2 && harmonicHits < 2) {
          score *= 0.45;
        }

        // Slight perceptual preference for mid musical register (C2..C6)
        if (m < 36) score *= 0.84;
        if (m > 88) score *= 0.86;

        if (score > bestScore) {
          bestScore = score;
          bestMidi = m;
        }
      }

      const voiceMinRatio = voice === 0 ? 0.32 : Math.max(0.24, 0.42 - options.sensitivity * 0.22);
      if (bestMidi < 0 || bestScore < frameMaxBinEnergy * voiceMinRatio) {
        break;
      }

      picked.push(bestMidi);
      activeSalience[bestMidi - MIN_MIDI] = bestScore;
      if (bestScore > globalMaxSalience) globalMaxSalience = bestScore;

      // Subtract realistic harmonic overtone decay so ghost harmonics vanish without erasing simultaneous octave/fifth chord voices
      const SUBTRACT_DECAY = [1.0, 0.54, 0.34, 0.23, 0.16, 0.11];
      const baseEnergy = residual[bestMidi];
      for (let h = 0; h < HARMONIC_OFFSETS.length; h++) {
        const hm = bestMidi + HARMONIC_OFFSETS[h];
        if (hm > EXT_MAX_MIDI) break;
        const subtractAmt =
          h === 0 ? residual[hm] : Math.min(residual[hm], baseEnergy * SUBTRACT_DECAY[h]);
        residual[hm] = Math.max(0, residual[hm] - subtractAmt);
        // Also damp immediate semitone bleed on strong notes
        if (h === 0) {
          if (hm - 1 >= MIN_MIDI) residual[hm - 1] *= 0.55;
          if (hm + 1 <= EXT_MAX_MIDI) residual[hm + 1] *= 0.55;
        }
      }
    }

    pitchSalienceFrames[f] = activeSalience;
  }

  onProgress?.({ stage: 'segment', progress: 84, detail: '正在切分音符时值、检测调性与智能分轨...' });

  // Sensitivity maps cleanly: sensitivity 0.9 -> low threshold (0.09), 0.2 -> high threshold (0.34)
  const onsetThresh = globalMaxSalience * (0.38 - options.sensitivity * 0.3);
  const sustainThresh = onsetThresh * 0.46;
  const minNoteFrames = Math.max(2, Math.round((options.minNoteMs / 1000) / hopSec));

  // Use mean onset flux (not maxOnset, which can be dominated by silence->first note) for repeated-note splitting
  let onsetSum = 0;
  for (let f = 0; f < numFrames; f++) onsetSum += onsetEnv[f];
  const meanOnset = onsetSum / Math.max(1, numFrames);
  const retriggerFluxThresh = meanOnset * (1.25 - options.sensitivity * 0.45);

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

    const closeNote = (endF: number) => {
      const len = endF - startF;
      if (len >= minNoteFrames && peakSal >= onsetThresh) {
        const avgSal = salSum / Math.max(1, count);
        const attackSharpness = Math.min(1, first2Sal / Math.max(1e-5, peakSal * 1.4));
        rawNotes.push({
          midi,
          startSec: startF * hopSec,
          durationSec: len * hopSec,
          velocity: Math.max(0.25, Math.min(0.96, Math.pow(peakSal / globalMaxSalience, 0.55))),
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
      const sal = pitchSalienceFrames[f][idx];
      const rawE = rawPitchFrames[f][idx];
      if (!inNote) {
        if (sal >= onsetThresh) {
          inNote = true;
          startF = f;
          gapFrames = 0;
          peakSal = sal;
          rawPeak = rawE;
          rawMin = rawE;
          salSum = sal;
          centSum = frameCentroids[f];
          count = 1;
          first2Sal = sal;
        }
      } else {
        // Detect repeated same-pitch re-articulation via un-smoothed raw fundamental valley->rebound + local spectral flux
        const localFlux = Math.max(
          onsetEnv[f] ?? 0,
          onsetEnv[f - 1] ?? 0,
          onsetEnv[f - 2] ?? 0
        );
        const hadDecay = rawMin < rawPeak * 0.68;
        const isReAttack =
          f > startF + Math.max(minNoteFrames + 2, 5) &&
          hadDecay &&
          rawE > rawMin * 1.38 &&
          sal >= onsetThresh &&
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
          centSum = frameCentroids[f];
          count = 1;
          first2Sal = sal;
        } else if (sal >= sustainThresh) {
          gapFrames = 0;
          if (sal > peakSal) peakSal = sal;
          if (rawE > rawPeak) {
            rawPeak = rawE;
            rawMin = rawE;
          } else if (rawE < rawMin) {
            rawMin = rawE;
          }
          salSum += sal;
          centSum += frameCentroids[f];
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

  rawNotes.sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);

  // Anchor beat 0 safely at or before the very first detected note so early notes never collide at beat 0
  const earliestNoteSec = rawNotes.length > 0 ? rawNotes[0].startSec : 0;
  const quantizeOriginSec = Math.min(tempoEst.phaseSec, earliestNoteSec);

  // Estimate musical key
  const detectedKey = estimateKeyFromNotes(rawNotes);

  // Build tracks depending on transcription mode
  const tracks: Track[] = [];
  const hints: { trackName: string; instrument: InstrumentId; reason: string }[] = [];

  if (options.mode === 'piano') {
    const pianoNotes = quantizeNotesToBeats(rawNotes, detectedBpm, quantizeOriginSec, options.quantizeGrid, options.maxPolyphony);
    tracks.push({
      id: createId('trk'),
      name: '识别全音域钢琴轨',
      instrument: 'grand_piano',
      color: '#f59e0b',
      volume: 0.86,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: pianoNotes,
    });
    hints.push({ trackName: '识别全音域钢琴轨', instrument: 'grand_piano', reason: '全音域多声部合一模式' });
  } else if (options.mode === 'melody') {
    // Skyline monophonic melody extraction: keep highest strong voice at each slice
    const monoRaw: RawDetectedNote[] = [];
    for (const n of rawNotes) {
      const overlaps = monoRaw.find(
        (m) => Math.abs(m.startSec - n.startSec) < 0.08
      );
      if (!overlaps) {
        monoRaw.push(n);
      } else if (n.midi > overlaps.midi && n.velocity >= overlaps.velocity * 0.72) {
        Object.assign(overlaps, n);
      }
    }
    const leadGuess = guessLeadInstrument(monoRaw, detectedKey, percussiveRatio);
    const melNotes = quantizeNotesToBeats(monoRaw, detectedBpm, quantizeOriginSec, options.quantizeGrid, options.maxPolyphony);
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
    hints.push({ trackName: '识别主旋律轨', instrument: leadGuess.instrument, reason: leadGuess.reason });
  } else {
    // Smart Multi-Track Separation: Melody + Harmony + Bass
    const melodyRaw: RawDetectedNote[] = [];
    const harmonyRaw: RawDetectedNote[] = [];
    const bassRaw: RawDetectedNote[] = [];

    // Group near-simultaneous notes (within 75ms window) to separate voices cleanly
    const clusters: RawDetectedNote[][] = [];
    for (const n of rawNotes) {
      const last = clusters[clusters.length - 1];
      if (last && Math.abs(last[0].startSec - n.startSec) <= 0.075) {
        last.push(n);
      } else {
        clusters.push([n]);
      }
    }

    const hasLowAndHigh =
      rawNotes.some((n) => n.midi < 54) && rawNotes.some((n) => n.midi >= 64);

    for (const cluster of clusters) {
      cluster.sort((a, b) => b.midi - a.midi); // highest first
      if (cluster.length === 1) {
        const only = cluster[0];
        if (hasLowAndHigh && only.midi < 52) {
          bassRaw.push(only);
        } else {
          melodyRaw.push(only);
        }
      } else {
        // Highest note -> melody (unless whole cluster is deep bass)
        const top = cluster[0];
        const bottom = cluster[cluster.length - 1];
        if (top.midi >= 55) {
          melodyRaw.push(top);
        } else {
          bassRaw.push(top);
        }

        for (let i = 1; i < cluster.length; i++) {
          const item = cluster[i];
          if (item === bottom && hasLowAndHigh && item.midi < 54) {
            bassRaw.push(item);
          } else {
            harmonyRaw.push(item);
          }
        }
      }
    }

    const leadGuess = guessLeadInstrument(melodyRaw, detectedKey, percussiveRatio);
    const melNotes = quantizeNotesToBeats(melodyRaw, detectedBpm, quantizeOriginSec, options.quantizeGrid, options.maxPolyphony);
    const harmNotes = quantizeNotesToBeats(harmonyRaw, detectedBpm, quantizeOriginSec, options.quantizeGrid, options.maxPolyphony);
    const bassNotes = quantizeNotesToBeats(bassRaw, detectedBpm, quantizeOriginSec, options.quantizeGrid, options.maxPolyphony);

    if (melNotes.length > 0) {
      tracks.push({
        id: createId('trk'),
        name: '主旋律轨 (AI 识别)',
        instrument: leadGuess.instrument,
        color: '#f59e0b',
        volume: 0.88,
        pan: -0.06,
        muted: false,
        solo: false,
        transpose: 0,
        notes: melNotes,
      });
      hints.push({ trackName: '主旋律轨', instrument: leadGuess.instrument, reason: leadGuess.reason });
    }

    if (harmNotes.length > 0) {
      const harmInst: InstrumentId =
        leadGuess.instrument === 'guzheng' || leadGuess.instrument === 'dizi'
          ? 'guzheng'
          : leadGuess.instrument === 'violin'
            ? 'harp'
            : 'electric_piano';
      tracks.push({
        id: createId('trk'),
        name: '和声伴奏轨 (AI 识别)',
        instrument: harmInst,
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
        instrument: harmInst,
        reason: '中音区同时发声的和弦伴奏声部',
      });
    }

    if (bassNotes.length > 0) {
      const bassInst: InstrumentId =
        leadGuess.instrument === 'violin' || leadGuess.instrument === 'flute'
          ? 'cello'
          : 'electric_bass';
      tracks.push({
        id: createId('trk'),
        name: '低音贝斯轨 (AI 识别)',
        instrument: bassInst,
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
        instrument: bassInst,
        reason: '低音区根音骨架 (< G3)',
      });
    }
  }

  // Optional Drum Track Extraction from HPSS percussive spectrogram (strict threshold avoids false hits on piano/guitar)
  if (options.detectDrums && percussiveRatio > 0.28 && numFrames > 16) {
    const lowEndBin = Math.min(maxBin - 1, Math.ceil((160 * fftSize) / sampleRate));
    const midStartBin = Math.min(maxBin - 1, Math.floor((240 * fftSize) / sampleRate));
    const midEndBin = Math.min(maxBin - 1, Math.ceil((2200 * fftSize) / sampleRate));
    const hiStartBin = Math.min(maxBin - 1, Math.floor((4500 * fftSize) / sampleRate));

    const bandEnv = (b0: number, b1: number) => {
      const arr = new Float32Array(numFrames);
      for (let f = 0; f < numFrames; f++) {
        const p = percFrames[f];
        let sum = 0;
        for (let k = b0; k <= b1; k++) sum += p[k];
        arr[f] = sum / Math.max(1, b1 - b0 + 1);
      }
      return arr;
    };

    const extractDrumHits = (env: Float32Array, midi: number, mult: number): RawDetectedNote[] => {
      let mean = 0;
      let peak = 0;
      for (let f = 0; f < numFrames; f++) {
        mean += env[f];
        if (env[f] > peak) peak = env[f];
      }
      mean /= numFrames;
      if (peak < mean * 3.1 || peak < 0.22) return [];
      const thresh = Math.max(mean * mult, peak * (0.5 - options.sensitivity * 0.16));
      const minGap = Math.max(5, Math.round(0.12 / hopSec));
      const hits: RawDetectedNote[] = [];
      let lastF = -minGap;
      for (let f = 1; f < numFrames - 1; f++) {
        if (f - lastF >= minGap && env[f] >= thresh && env[f] >= env[f - 1] && env[f] > env[f + 1]) {
          hits.push({
            midi,
            startSec: f * hopSec,
            durationSec: 0.18,
            velocity: Math.max(0.4, Math.min(0.95, env[f] / peak)),
            avgCentroidHz: 500,
            attackSharpness: 1,
          });
          lastF = f;
        }
      }
      return hits;
    };

    const kicks = extractDrumHits(bandEnv(2, lowEndBin), 36, 2.5);
    const snares = extractDrumHits(bandEnv(midStartBin, midEndBin), 38, 2.7);
    const hats = extractDrumHits(bandEnv(hiStartBin, maxBin - 1), 42, 2.5);
    const allDrumRaw = [...kicks, ...snares, ...hats];

    if (allDrumRaw.length >= 4) {
      const drumNotes = quantizeNotesToBeats(allDrumRaw, detectedBpm, quantizeOriginSec, options.quantizeGrid || 0.25);
      tracks.push({
        id: createId('trk'),
        name: '打击乐鼓组轨 (HPSS 识别)',
        instrument: 'drum_kit',
        color: '#f97316',
        volume: 0.72,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: drumNotes,
      });
      hints.push({
        trackName: '打击乐鼓组轨',
        instrument: 'drum_kit',
        reason: `检测到明显瞬态打击能量 (${Math.round(percussiveRatio * 100)}%)`,
      });
    }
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

  onProgress?.({ stage: 'done', progress: 100, detail: `扒谱完成：识别出 ${totalNotes} 个音符，速度 ${detectedBpm} BPM` });

  const project: ScoreProject = {
    id: createId('proj'),
    title: `${cleanTitle} (扒谱)`,
    subtitle: `音频智能扒谱 · ${detectedBpm} BPM · ${tracks.length} 轨道 · ${totalNotes} 音符`,
    bpm: detectedBpm,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: detectedKey,
    tracks,
    sourceAudioName: fileName,
  };

  return {
    project,
    meta: {
      durationSeconds,
      detectedBpm,
      detectedKey,
      totalNotes,
      waveformPeaks,
      spectrogramPreview,
      detectedInstrumentHints: hints,
    },
  };
}

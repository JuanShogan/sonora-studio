import {
  TranscriptionOptions,
  TranscriptionPitchRange,
  TranscriptionResult,
} from '../types/music';
import { DEFAULT_TRANSCRIPTION_OPTIONS, TranscriptionProgress } from './audioTranscriber';
import { downmixAndResample } from './fft';
import {
  annotateNoteTimbre,
  buildTranscribedProject,
  computeSharedAudioFeatures,
  PITCH_RANGE_BOUNDS,
  RawDetectedNote,
  SharedAudioFeatures,
} from './postProcess';

// Spotify Basic Pitch ICASSP 2022 model constants
const BP_SAMPLE_RATE = 22050;
const BP_FFT_HOP = 256;
const BP_ANNOTATIONS_FPS = Math.floor(BP_SAMPLE_RATE / BP_FFT_HOP); // 86 fps
const BP_WINDOW_SEC = 2;
const BP_ANNOT_N_FRAMES = BP_ANNOTATIONS_FPS * BP_WINDOW_SEC; // 172
const BP_AUDIO_N_SAMPLES = BP_SAMPLE_RATE * BP_WINDOW_SEC - BP_FFT_HOP;
const BP_WINDOW_OFFSET =
  (BP_FFT_HOP / BP_SAMPLE_RATE) * (BP_ANNOT_N_FRAMES - BP_AUDIO_N_SAMPLES / BP_FFT_HOP) + 0.0018;
const BP_MIDI_OFFSET = 21; // A0
const BP_NUM_PITCHES = 88; // A0..C8

export interface NeuralInferenceCache {
  fileName: string;
  frames: Float32Array[]; // nFrames x 88
  onsets: Float32Array[]; // nFrames x 88
  contourCents?: Int8Array[]; // nFrames x 88 compact sub-semitone pitch deviation (-50..+50 cents)
  features: SharedAudioFeatures;
}

export function modelFrameToSeconds(frame: number): number {
  return Math.max(
    0,
    (frame * BP_FFT_HOP) / BP_SAMPLE_RATE -
      BP_WINDOW_OFFSET * Math.floor(frame / BP_ANNOT_N_FRAMES)
  );
}

/** Inverse of modelFrameToSeconds for accurate frame indexing on long tracks. */
export function secondsToModelFrame(sec: number, maxFrame: number): number {
  if (sec <= 0 || maxFrame <= 0) return 0;
  const approxFps = BP_SAMPLE_RATE / BP_FFT_HOP - (BP_WINDOW_OFFSET * (BP_SAMPLE_RATE / BP_FFT_HOP)) / BP_ANNOT_N_FRAMES;
  let f = Math.max(0, Math.min(maxFrame, Math.round(sec * approxFps)));
  while (f < maxFrame && modelFrameToSeconds(f + 1) <= sec) f++;
  while (f > 0 && modelFrameToSeconds(f) > sec) f--;
  return f;
}

/**
 * Clean, zero-mutation, NaN-safe TypeScript decoder for Spotify Basic Pitch
 * (frames, onsets) posterior activation matrices into RawDetectedNote events.
 */
export function decodeBasicPitchActivations(
  framesIn: readonly (readonly number[] | Float32Array)[],
  onsetsIn: readonly (readonly number[] | Float32Array)[],
  options: {
    sensitivity: number;
    minNoteMs: number;
    pitchRange?: TranscriptionPitchRange;
    melodiaTrick?: boolean;
    energyTolerance?: number;
    /** Optional acoustic onset envelope (11.6ms hop) to reject sustain-tail false re-triggers */
    onsetEnv?: Float32Array;
    onsetHopSec?: number;
  }
): RawDetectedNote[] {
  const nFrames = Math.min(framesIn.length, onsetsIn.length);
  if (nFrames < 3) return [];

  const sens = Math.max(0.15, Math.min(0.95, options.sensitivity));
  // Calibrated around Spotify's ICASSP defaults (onset≈0.50, frame≈0.30 at default sens=0.58)
  const onsetThresh = Math.max(0.22, Math.min(0.78, 0.82 - sens * 0.54));
  const frameThresh = Math.max(0.12, Math.min(0.56, 0.55 - sens * 0.42));
  const minNoteFrames = Math.max(
    2,
    Math.round(((options.minNoteMs || 70) / 1000) * BP_ANNOTATIONS_FPS)
  );
  const energyTolerance = options.energyTolerance ?? 9;
  const melodiaTrick = options.melodiaTrick ?? true;

  // Precompute locally normalized acoustic onset strength when audio onset envelope is provided
  let normAcOnset: Float32Array | null = null;
  const acHopSec = options.onsetHopSec ?? BP_FFT_HOP / BP_SAMPLE_RATE;
  if (options.onsetEnv && options.onsetEnv.length > 8) {
    const env = options.onsetEnv;
    const n = env.length;
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + env[i];
    const half = Math.max(8, Math.round(0.45 / acHopSec));
    normAcOnset = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - half);
      const b = Math.min(n, i + half + 1);
      const locMean = (prefix[b] - prefix[a]) / (b - a);
      normAcOnset[i] = locMean > 1e-6 ? env[i] / locMean : 0;
    }
  }
  const acStrengthAtSec = (sec: number): number => {
    if (!normAcOnset) return 2.0;
    const idx = Math.max(0, Math.min(normAcOnset.length - 1, Math.round(sec / acHopSec)));
    let mx = 0;
    for (let k = Math.max(0, idx - 2); k <= Math.min(normAcOnset.length - 1, idx + 2); k++) {
      if (normAcOnset[k] > mx) mx = normAcOnset[k];
    }
    return mx;
  };

  const [minMidi, maxMidi] = PITCH_RANGE_BOUNDS[options.pitchRange ?? 'full'];
  const minBin = Math.max(0, Math.floor(minMidi - BP_MIDI_OFFSET));
  const maxBin = Math.min(BP_NUM_PITCHES - 1, Math.floor(maxMidi - BP_MIDI_OFFSET));

  // Build non-mutating Float32Array working copies constrained to requested pitch range
  const frames: Float32Array[] = new Array(nFrames);
  const onsets: Float32Array[] = new Array(nFrames);
  let onsetMax = 0;

  for (let t = 0; t < nFrames; t++) {
    const fRow = new Float32Array(BP_NUM_PITCHES);
    const oRow = new Float32Array(BP_NUM_PITCHES);
    const srcF = framesIn[t];
    const srcO = onsetsIn[t];
    for (let b = minBin; b <= maxBin; b++) {
      const fv = srcF[b] ?? 0;
      const ov = srcO[b] ?? 0;
      fRow[b] = fv;
      oRow[b] = ov;
      if (ov > onsetMax) onsetMax = ov;
    }
    frames[t] = fRow;
    onsets[t] = oRow;
  }

  // Infer additional soft onsets from sharp positive frame-activation rises (NaN-safe!)
  const nDiff = 2;
  const frameDiff: Float32Array[] = new Array(nFrames);
  let frameDiffMax = 0;
  for (let t = 0; t < nFrames; t++) {
    const row = new Float32Array(BP_NUM_PITCHES);
    if (t >= nDiff) {
      const cur = frames[t];
      const prev1 = frames[t - 1];
      const prev2 = frames[t - 2];
      for (let b = minBin; b <= maxBin; b++) {
        const d = Math.min(cur[b] - prev1[b], cur[b] - prev2[b]);
        if (d > 0) {
          row[b] = d;
          if (d > frameDiffMax) frameDiffMax = d;
        }
      }
    }
    frameDiff[t] = row;
  }

  const inferredOnsets: Float32Array[] = new Array(nFrames);
  const scaleDiff = frameDiffMax > 1e-7 && onsetMax > 1e-7 ? onsetMax / frameDiffMax : 0;
  for (let t = 0; t < nFrames; t++) {
    const row = new Float32Array(BP_NUM_PITCHES);
    const oRow = onsets[t];
    const dRow = frameDiff[t];
    for (let b = minBin; b <= maxBin; b++) {
      row[b] = Math.max(oRow[b], dRow[b] * scaleDiff);
    }
    inferredOnsets[t] = row;
  }

  // Local maxima in time on inferredOnsets exceeding onsetThresh,
  // with ±2-frame peak radius, per-pitch refractory NMS, and sustain-tail ripple rejection
  const onsetPeaks: { t: number; b: number }[] = [];
  const peakRadius = 2;
  const refractoryFrames = Math.max(5, Math.round(0.072 * BP_ANNOTATIONS_FPS)); // ~72ms

  for (let b = minBin; b <= maxBin; b++) {
    const pitchPeaks: { t: number; b: number; v: number }[] = [];
    for (let t = 0; t < nFrames; t++) {
      const v = inferredOnsets[t][b];
      if (v <= onsetThresh) continue;

      let isMax = true;
      for (let d = 1; d <= peakRadius; d++) {
        if (t - d >= 0 && inferredOnsets[t - d][b] >= v) {
          isMax = false;
          break;
        }
        if (t + d < nFrames && inferredOnsets[t + d][b] > v) {
          isMax = false;
          break;
        }
      }
      if (!isMax) continue;

      // Reject CNN onset ripples riding on an already-sustaining note tail (piano pedal / reverb)
      const fPrev1 = t >= 1 ? frames[t - 1][b] : 0;
      const fPrev2 = t >= 2 ? frames[t - 2][b] : 0;
      const fPrev3 = t >= 3 ? frames[t - 3][b] : 0;
      const alreadySustaining =
        fPrev1 >= frameThresh * 1.15 &&
        fPrev2 >= frameThresh * 1.15 &&
        fPrev3 >= frameThresh * 1.15;

      if (alreadySustaining) {
        let minBack = v;
        for (let k = Math.max(0, t - 6); k < t; k++) {
          if (inferredOnsets[k][b] < minBack) minBack = inferredOnsets[k][b];
        }
        const prom = v - minBack;
        const acStr = acStrengthAtSec(modelFrameToSeconds(t));
        const strongNeuralReattack = v >= Math.min(0.82, onsetThresh + 0.14) && prom >= 0.2;
        const acousticBackedReattack =
          normAcOnset !== null
            ? v >= onsetThresh + 0.04 && prom >= 0.16 && acStr >= 1.4
            : v >= onsetThresh + 0.06 && prom >= 0.22;
        if (!strongNeuralReattack && !acousticBackedReattack) {
          continue;
        }
      }

      const prevPeak = pitchPeaks[pitchPeaks.length - 1];
      if (prevPeak && t - prevPeak.t < refractoryFrames) {
        if (v > prevPeak.v) {
          pitchPeaks[pitchPeaks.length - 1] = { t, b, v };
        }
      } else {
        pitchPeaks.push({ t, b, v });
      }
    }
    for (const p of pitchPeaks) {
      onsetPeaks.push({ t: p.t, b: p.b });
    }
  }
  // Process in reverse chronological order (matching Basic Pitch's greedy energy consumption)
  onsetPeaks.sort((a, b) => b.t - a.t || a.b - b.b);

  const remaining: Float32Array[] = frames.map((r) => r.slice());
  const notes: RawDetectedNote[] = [];

  for (const peak of onsetPeaks) {
    const startT = peak.t;
    const b = peak.b;
    if (startT >= nFrames - 1) continue;

    let i = startT + 1;
    let belowCount = 0;
    while (i < nFrames - 1 && belowCount < energyTolerance) {
      if (remaining[i][b] < frameThresh) belowCount++;
      else belowCount = 0;
      i++;
    }
    i -= belowCount;

    if (i - startT < minNoteFrames) continue;

    let ampSum = 0;
    for (let j = startT; j < i; j++) {
      ampSum += frames[j][b];
      remaining[j][b] = 0;
      if (b + 1 < BP_NUM_PITCHES) remaining[j][b + 1] = 0;
      if (b - 1 >= 0) remaining[j][b - 1] = 0;
    }

    const avgAmp = ampSum / Math.max(1, i - startT);
    const startSec = modelFrameToSeconds(startT);
    const endSec = modelFrameToSeconds(i);
    notes.push({
      midi: b + BP_MIDI_OFFSET,
      startSec,
      durationSec: Math.max(0.04, endSec - startSec),
      velocity: Math.max(0.24, Math.min(0.96, Math.pow(Math.min(1, avgAmp * 1.18), 0.7))),
      avgCentroidHz: 1100,
      attackSharpness: 0.55,
    });
  }

  // Melodia trick: recover sustained notes with soft/legato onsets (strings, vocals, pads)
  if (melodiaTrick) {
    // Scale iteration budget with song length so dense choruses don't starve quiet intros
    const maxExtraIterations = Math.min(1200, Math.max(450, Math.round(nFrames / 18)));
    const minLegatoFrames = Math.max(minNoteFrames, Math.round(0.115 * BP_ANNOTATIONS_FPS));
    for (let iter = 0; iter < maxExtraIterations; iter++) {
      let peakVal = 0;
      let peakT = -1;
      let peakB = -1;
      for (let t = 0; t < nFrames; t++) {
        const row = remaining[t];
        for (let b = minBin; b <= maxBin; b++) {
          if (row[b] > peakVal) {
            peakVal = row[b];
            peakT = t;
            peakB = b;
          }
        }
      }
      if (peakVal <= frameThresh * 1.06 || peakT < 0 || peakB < 0) break;

      remaining[peakT][peakB] = 0;

      // Forward sweep
      let i = peakT + 1;
      let k = 0;
      while (i < nFrames - 1 && k < energyTolerance) {
        if (remaining[i][peakB] < frameThresh) k++;
        else k = 0;
        remaining[i][peakB] = 0;
        if (peakB + 1 < BP_NUM_PITCHES) remaining[i][peakB + 1] = 0;
        if (peakB - 1 >= 0) remaining[i][peakB - 1] = 0;
        i++;
      }
      const iEnd = Math.min(nFrames - 1, Math.max(peakT + 1, i - 1 - k));

      // Backward sweep
      i = peakT - 1;
      k = 0;
      while (i > 0 && k < energyTolerance) {
        if (remaining[i][peakB] < frameThresh) k++;
        else k = 0;
        remaining[i][peakB] = 0;
        if (peakB + 1 < BP_NUM_PITCHES) remaining[i][peakB + 1] = 0;
        if (peakB - 1 >= 0) remaining[i][peakB - 1] = 0;
        i--;
      }
      const iStart = Math.max(0, Math.min(peakT, i + 1 + k));

      if (iEnd - iStart < minLegatoFrames) continue;

      let ampSum = 0;
      for (let j = iStart; j < iEnd; j++) ampSum += frames[j][peakB];
      const avgAmp = ampSum / Math.max(1, iEnd - iStart);
      if (avgAmp < frameThresh * 1.02) continue;

      const startSec = modelFrameToSeconds(iStart);
      const endSec = modelFrameToSeconds(iEnd);
      notes.push({
        midi: peakB + BP_MIDI_OFFSET,
        startSec,
        durationSec: Math.max(0.04, endSec - startSec),
        velocity: Math.max(0.22, Math.min(0.95, Math.pow(Math.min(1, avgAmp * 1.15), 0.72))),
        avgCentroidHz: 1100,
        attackSharpness: 0.35,
      });
    }
  }

  notes.sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);
  return notes;
}

/**
 * Model frame activations can outlast the signal, particularly in reverb.
 * Only trim a trailing decay, never silence between phrases. Require a weak
 * neural attack to discard a new note there (preserves soft final attacks).
 */
export function refineNeuralNotes(notes: RawDetectedNote[], cache: NeuralInferenceCache): RawDetectedNote[] {
  const { frameRms, centroidHopSec: hop } = cache.features;
  if (!frameRms.length || !hop || !cache.onsets.length) return notes;
  let peak = 0;
  for (const rms of frameRms) peak = Math.max(peak, rms);
  if (!peak) return notes;
  let end = frameRms.length;
  while (end && frameRms[end - 1] < peak * 0.06) end--;
  const tail = (frameRms.length - end) * hop >= 0.3 ? end * hop : Infinity;

  // Sort by pitch within synchronous attacks so the lower note is available.
  const result: RawDetectedNote[] = [];
  const last = new Map<number, RawDetectedNote>();
  const byOnset = [...notes].sort((a, b) => a.startSec - b.startSec);
  for (let i = 0; i < byOnset.length;) {
    let j = i + 1;
    while (j < byOnset.length && byOnset[j].startSec - byOnset[i].startSec < 0.03) j++;
    const chord = byOnset.slice(i, j).sort((a, b) => a.midi - b.midi);
    byOnset.splice(i, chord.length, ...chord);
    i = j;
  }
  for (const n of byOnset) {
    const f = secondsToModelFrame(n.startSec, cache.onsets.length - 1);
    let attack = 0;
    for (let t = Math.max(0, f - 3); t <= Math.min(f + 3, cache.onsets.length - 1); t++) {
      attack = Math.max(attack, cache.onsets[t][n.midi - BP_MIDI_OFFSET] ?? 0);
    }
    if (n.startSec >= tail && attack < 0.32) continue;
    const note = { ...n };
    if (note.startSec < tail - 0.1) note.durationSec = Math.min(note.durationSec, tail - note.startSec);
    // A short recovery inside a louder, sustained octave often represents
    // a partial. Keep unisons, comparable octaves and independent endings.
    const lower = last.get(note.midi - 12);
    const upper = last.get(note.midi + 12);
    const activeOctave = [lower, upper].some(other =>
      other && other.startSec + other.durationSec > note.startSec);
    if (attack < 0.3 && note.durationSec < 0.2 && activeOctave) continue;
    // Reject short, weaker octave fragments embedded in a longer note.
    // The independent onset must either coincide or be a weak re-trigger.
    if (lower && note.durationSec < 0.7 && note.velocity < lower.velocity * 0.74 &&
        note.durationSec < lower.durationSec * 0.74 &&
        note.startSec + note.durationSec <= lower.startSec + lower.durationSec + 0.05 &&
        (note.startSec - lower.startSec < 0.055 || attack < 0.6)) continue;
    const prev = last.get(note.midi);
    if (prev && attack < 0.3 && prev.startSec + prev.durationSec >= note.startSec - 0.12) {
      prev.durationSec = Math.max(prev.durationSec, note.startSec + note.durationSec - prev.startSec);
      continue;
    }
    result.push(note);
    last.set(note.midi, note);
  }
  return result.sort((a, b) => a.startSec - b.startSec || b.midi - a.midi);
}

/**
 * Re-decodes a cached Basic Pitch neural inference output instantly (< 40ms)
 * when the user tweaks sensitivity, quantization, pitch range, mode, drums, or BPM!
 */
export function decodeNeuralCache(
  cache: NeuralInferenceCache,
  optionsInput: Partial<TranscriptionOptions> = {}
): TranscriptionResult {
  const options: TranscriptionOptions = {
    ...DEFAULT_TRANSCRIPTION_OPTIONS,
    ...optionsInput,
    engine: 'neural',
  };

  const raw = decodeBasicPitchActivations(cache.frames, cache.onsets, {
    sensitivity: options.sensitivity,
    minNoteMs: options.minNoteMs,
    pitchRange: options.pitchRange,
    melodiaTrick: true,
    energyTolerance: 9,
    onsetEnv: cache.features.onsetEnv,
    onsetHopSec: cache.features.onsetHopSec,
  });

  // Let the user recover quiet doubled parts by increasing sensitivity.
  const decoded = options.sensitivity >= 0.75 ? raw : refineNeuralNotes(raw, cache);

  // Measure per-note vibrato/pitch-bend depth from Basic Pitch's compact neural contour map!
  const withVibrato = cache.contourCents
    ? decoded.map((n) => {
        const b = n.midi - BP_MIDI_OFFSET;
        if (b < 0 || b >= BP_NUM_PITCHES) return n;
        const maxFrame = cache.contourCents!.length - 1;
        const f0 = secondsToModelFrame(n.startSec, maxFrame);
        const f1 = secondsToModelFrame(n.startSec + n.durationSec, maxFrame);
        if (f1 - f0 < 4) return n;
        let sum = 0;
        let sumSq = 0;
        let cnt = 0;
        for (let t = f0; t <= f1; t++) {
          const c = cache.contourCents![t][b];
          sum += c;
          sumSq += c * c;
          cnt++;
        }
        const mean = sum / Math.max(1, cnt);
        const std = Math.sqrt(Math.max(0, sumSq / Math.max(1, cnt) - mean * mean));
        return { ...n, vibratoCents: Math.min(45, std * 1.45) };
      })
    : decoded;

  const enriched = annotateNoteTimbre(withVibrato, cache.features);
  return buildTranscribedProject(enriched, cache.features, cache.fileName, options, {
    engineUsed: 'neural',
  });
}

// Singleton cached BasicPitch model instance
interface BasicPitchLike {
  model: Promise<unknown>;
  prepareData: (audio: Float32Array) => Promise<[TensorLike, number]>;
  evaluateSingleFrame: (input: TensorLike, batch: number) => Promise<[TensorLike, TensorLike, TensorLike]>;
  unwrapOutput: (t: TensorLike) => TensorLike;
}

interface TensorLike {
  shape: number[];
  slice: (begin: number[], size: number[]) => TensorLike;
  array: () => Promise<number[][]>;
  dispose: () => void;
}

let cachedModelPromise: Promise<BasicPitchLike> | null = null;

function resolveModelUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const base = typeof document !== 'undefined' && document.baseURI ? document.baseURI : window.location.href;
    return new URL('./models/basic-pitch/model.json', base).href;
  }
  return './models/basic-pitch/model.json';
}

async function loadBasicPitchModel(): Promise<BasicPitchLike> {
  if (!cachedModelPromise) {
    cachedModelPromise = (async () => {
      const mod = await import('@spotify/basic-pitch');
      const bp = new mod.BasicPitch(resolveModelUrl()) as unknown as BasicPitchLike;
      await bp.model;
      return bp;
    })().catch((err) => {
      cachedModelPromise = null;
      throw err;
    });
  }
  return cachedModelPromise;
}

/**
 * Resample AudioBuffer cleanly to 22,050 Hz mono using Web Audio OfflineAudioContext when available,
 * falling back to our Lanczos-3 windowed-sinc resampler.
 */
async function resampleAudioBufferTo22kMono(
  audioBuffer: AudioBuffer,
  maxDurationSec = 240
): Promise<Float32Array> {
  const targetSec = Math.min(audioBuffer.duration, maxDurationSec);
  const targetLength = Math.max(1, Math.floor(targetSec * BP_SAMPLE_RATE));

  if (typeof OfflineAudioContext !== 'undefined' && audioBuffer.sampleRate !== BP_SAMPLE_RATE) {
    try {
      const offline = new OfflineAudioContext(1, targetLength, BP_SAMPLE_RATE);
      const src = offline.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      const raw = rendered.getChannelData(0);
      // Run through DC removal + RMS-aware dynamic normalization at identical sample rate
      return downmixAndResample([raw], BP_SAMPLE_RATE, BP_SAMPLE_RATE, maxDurationSec);
    } catch {
      // Fallback to pure-TS Lanczos-3 resampler below
    }
  }

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  return downmixAndResample(channels, audioBuffer.sampleRate, BP_SAMPLE_RATE, maxDurationSec);
}

/**
 * Runs Spotify Basic Pitch neural polyphonic audio transcription in the browser
 * with leak-free explicit tensor disposal, smooth progress updates, and cached outputs.
 */
export async function transcribeWithNeuralModel(
  audioBuffer: AudioBuffer,
  fileName: string,
  optionsInput: Partial<TranscriptionOptions> = {},
  onProgress?: (p: TranscriptionProgress) => void
): Promise<{ result: TranscriptionResult; cache: NeuralInferenceCache }> {
  onProgress?.({ stage: 'resample', progress: 8, detail: '正在高质量重采样至 22.05 kHz 单声道...' });
  const mono22k = await resampleAudioBufferTo22kMono(audioBuffer, 240);

  onProgress?.({ stage: 'features', progress: 18, detail: '正在分析节拍 BPM、频谱与打击乐能量...' });
  const features = computeSharedAudioFeatures(mono22k, BP_SAMPLE_RATE);

  onProgress?.({ stage: 'model', progress: 28, detail: '正在载入本地 Basic Pitch 神经网络模型 (916 KB)...' });
  const bp = await loadBasicPitchModel();

  onProgress?.({ stage: 'infer', progress: 35, detail: '正在执行 AI 神经网络多音高与起音推理...' });

  const [reshapedInput, audioOriginalLength] = await bp.prepareData(mono22k);
  const totalBatches = reshapedInput.shape[0] ?? 0;
  const nOutputFramesOriginal = Math.floor(audioOriginalLength * (BP_ANNOTATIONS_FPS / BP_SAMPLE_RATE));

  const allFrames: Float32Array[] = [];
  const allOnsets: Float32Array[] = [];
  const allContourCents: Int8Array[] = [];
  let calculatedFrames = 0;

  try {
    for (let i = 0; i < totalBatches; i++) {
      const pct = 35 + Math.round((i / Math.max(1, totalBatches)) * 52);
      onProgress?.({
        stage: 'infer',
        progress: pct,
        detail: `AI 神经网络推理中 (${i + 1}/${totalBatches} 片段)...`,
      });

      const [fRaw, oRaw, cRaw] = await bp.evaluateSingleFrame(reshapedInput, i);
      let uFrames = bp.unwrapOutput(fRaw);
      let uOnsets = bp.unwrapOutput(oRaw);
      let uContours = bp.unwrapOutput(cRaw);
      // Dispose raw tensors immediately to prevent WebGL memory leaks
      fRaw.dispose();
      oRaw.dispose();
      cRaw.dispose();

      const chunkFrames = uFrames.shape[0] ?? 0;
      if (calculatedFrames >= nOutputFramesOriginal) {
        uFrames.dispose();
        uOnsets.dispose();
        uContours.dispose();
        continue;
      }

      if (calculatedFrames + chunkFrames > nOutputFramesOriginal) {
        const keep = nOutputFramesOriginal - calculatedFrames;
        const trimmedF = uFrames.slice([0, 0], [keep, -1]);
        const trimmedO = uOnsets.slice([0, 0], [keep, -1]);
        const trimmedC = uContours.slice([0, 0], [keep, -1]);
        uFrames.dispose();
        uOnsets.dispose();
        uContours.dispose();
        uFrames = trimmedF;
        uOnsets = trimmedO;
        uContours = trimmedC;
      }

      const fArr = await uFrames.array();
      const oArr = await uOnsets.array();
      const cArr = await uContours.array();
      uFrames.dispose();
      uOnsets.dispose();
      uContours.dispose();

      for (let r = 0; r < fArr.length; r++) {
        allFrames.push(Float32Array.from(fArr[r]));
        allOnsets.push(Float32Array.from(oArr[r]));
        // Compress 264 contour bins (3 bins/semitone) into 88 signed cent offsets (-33..+33 cents)
        const cRow = cArr[r];
        const compact = new Int8Array(BP_NUM_PITCHES);
        if (cRow && cRow.length >= BP_NUM_PITCHES * 3) {
          for (let b = 0; b < BP_NUM_PITCHES; b++) {
            const c0 = cRow[b * 3] ?? 0;
            const c1 = cRow[b * 3 + 1] ?? 0;
            const c2 = cRow[b * 3 + 2] ?? 0;
            const sum = c0 + c1 + c2;
            if (sum > 0.05) {
              // Weighted centroid within the 3 sub-semitone bins -> -33..+33 cents
              compact[b] = Math.round(((c2 - c0) / sum) * 33);
            }
          }
        }
        allContourCents.push(compact);
      }
      calculatedFrames += fArr.length;

      // Yield briefly to keep UI animations & cancel responsiveness smooth
      if (i % 2 === 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  } finally {
    reshapedInput.dispose();
  }

  onProgress?.({ stage: 'decode', progress: 92, detail: '正在解码多声部音符、分析原音频音色特征与智能分轨...' });

  const cache: NeuralInferenceCache = {
    fileName,
    frames: allFrames,
    onsets: allOnsets,
    contourCents: allContourCents,
    features,
  };

  const result = decodeNeuralCache(cache, optionsInput);

  onProgress?.({
    stage: 'done',
    progress: 100,
    detail: `AI 神经扒谱完成：识别 ${result.meta.totalNotes} 音符 · ${result.meta.detectedBpm} BPM`,
  });

  return { result, cache };
}

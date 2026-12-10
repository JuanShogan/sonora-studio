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
  }
): RawDetectedNote[] {
  const nFrames = Math.min(framesIn.length, onsetsIn.length);
  if (nFrames < 3) return [];

  const sens = Math.max(0.15, Math.min(0.95, options.sensitivity));
  // Calibrated around Spotify's ICASSP defaults (onset=0.50, frame=0.30 at sens=0.52)
  const onsetThresh = Math.max(0.18, Math.min(0.76, 0.78 - sens * 0.56));
  const frameThresh = Math.max(0.11, Math.min(0.56, 0.52 - sens * 0.42));
  const minNoteFrames = Math.max(
    2,
    Math.round(((options.minNoteMs || 70) / 1000) * BP_ANNOTATIONS_FPS)
  );
  const energyTolerance = options.energyTolerance ?? 9;
  const melodiaTrick = options.melodiaTrick ?? true;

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

  // Local maxima in time on inferredOnsets exceeding onsetThresh
  const onsetPeaks: { t: number; b: number }[] = [];
  for (let b = minBin; b <= maxBin; b++) {
    for (let t = 0; t < nFrames; t++) {
      const v = inferredOnsets[t][b];
      if (v <= onsetThresh) continue;
      const prev = t > 0 ? inferredOnsets[t - 1][b] : -1;
      const next = t < nFrames - 1 ? inferredOnsets[t + 1][b] : -1;
      if (v > prev && v > next) {
        onsetPeaks.push({ t, b });
      }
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
    const maxExtraIterations = 450;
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
      if (peakVal <= frameThresh || peakT < 0 || peakB < 0) break;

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

      if (iEnd - iStart < minNoteFrames) continue;

      let ampSum = 0;
      for (let j = iStart; j < iEnd; j++) ampSum += frames[j][peakB];
      const avgAmp = ampSum / Math.max(1, iEnd - iStart);
      if (avgAmp < frameThresh * 0.92) continue;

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

  const decoded = decodeBasicPitchActivations(cache.frames, cache.onsets, {
    sensitivity: options.sensitivity,
    minNoteMs: options.minNoteMs,
    pitchRange: options.pitchRange,
    melodiaTrick: true,
    energyTolerance: 9,
  });

  // Measure per-note vibrato/pitch-bend depth from Basic Pitch's compact neural contour map!
  const withVibrato = cache.contourCents
    ? decoded.map((n) => {
        const b = n.midi - BP_MIDI_OFFSET;
        if (b < 0 || b >= BP_NUM_PITCHES) return n;
        const f0 = Math.max(0, Math.floor(n.startSec * BP_ANNOTATIONS_FPS));
        const f1 = Math.min(
          cache.contourCents!.length - 1,
          Math.ceil((n.startSec + n.durationSec) * BP_ANNOTATIONS_FPS)
        );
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
  maxDurationSec = 150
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
  const mono22k = await resampleAudioBufferTo22kMono(audioBuffer, 150);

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

import { matchRenderedVoices } from './renderMatch';
import { TranscriptionOptions, TranscriptionResult } from '../types/music';
import {
  DEFAULT_TRANSCRIPTION_OPTIONS,
  transcribeAudioSamples,
  TranscriptionProgress,
} from './audioTranscriber';
import {
  decodeNeuralCache,
  NeuralInferenceCache,
  transcribeWithNeuralModel,
} from './neuralTranscriber';
import { analyzeSourceTone, attachToneProfile, calibrateMastering, describeMastering } from '../audio/toneMatch';
import type { WorkerMessage, WorkerRequest } from './transcribeWorker';

export interface RunTranscriptionOutput {
  result: TranscriptionResult;
  neuralCache?: NeuralInferenceCache;
}

function channelsOf(audioBuffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(new Float32Array(audioBuffer.getChannelData(ch)));
  }
  return channels;
}

/**
 * Final assembly step shared by both engines:
 * 1. make sure the source tone profile is attached
 * 2. run a short offline montage render to measure the real synth spectrum
 * 3. derive the corrective mastering EQ so the playback tonally matches the source
 */
async function finalizeMastering(
  result: TranscriptionResult,
  audioBuffer: AudioBuffer,
  mode: TranscriptionOptions['mode'],
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  let profile = result.meta.toneProfile;
  if (!profile) {
    try {
      profile = analyzeSourceTone(channelsOf(audioBuffer), audioBuffer.sampleRate);
      result = attachToneProfile(result, profile);
    } catch {
      return result;
    }
  }
  if (!profile) return result;

  onProgress?.({
    stage: 'mastering',
    progress: 96,
    detail: '正在按乐谱离线试奏，校准音色与响度...',
  });

  try {
    if (mode === 'multitrack') result = await matchRenderedVoices(result, audioBuffer);
  } catch {
    // Optional calibration must never discard a successful transcription.
  }

  try {
    const mastering = await calibrateMastering(result.project, profile, {
      measure: true,
      maxSeconds: 8,
    });
    return {
      ...result,
      project: { ...result.project, mastering },
      meta: {
        ...result.meta,
        masteringSummary: describeMastering(mastering),
      },
    };
  } catch {
    return result;
  }
}

/**
 * Runs DSP audio transcription inside a dedicated Web Worker (with graceful main-thread fallback).
 */
export function runDspTranscription(
  audioBuffer: AudioBuffer,
  fileName: string,
  options: Partial<TranscriptionOptions>,
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(new Float32Array(audioBuffer.getChannelData(ch)));
  }

  return new Promise((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      try {
        resolve(transcribeAudioSamples(channels, audioBuffer.sampleRate, fileName, options, onProgress));
      } catch (err) {
        reject(err);
      }
      return;
    }

    let worker: Worker;
    try {
      worker = new Worker(new URL('./transcribeWorker.ts', import.meta.url), { type: 'module' });
    } catch {
      try {
        resolve(transcribeAudioSamples(channels, audioBuffer.sampleRate, fileName, options, onProgress));
      } catch (err) {
        reject(err);
      }
      return;
    }

    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress?.(msg.payload);
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve(msg.payload);
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(msg.message));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(err.message || '音频识别 Worker 启动失败'));
    };

    const req: WorkerRequest = {
      channels,
      sampleRate: audioBuffer.sampleRate,
      fileName,
      options: { ...options, engine: 'dsp' },
    };

    worker.postMessage(
      req,
      channels.map((c) => c.buffer)
    );
  });
}

/**
 * Unified transcription entry point supporting:
 * - 'neural' (default): Spotify Basic Pitch CNN neural model (local 916 KB weights) with transparent fallback to DSP
 * - 'dsp': Upgraded multi-resolution 8192/2048 STFT + whitening + tuning + Viterbi DSP engine in Web Worker
 */
export async function runAudioTranscriptionWithCache(
  audioBuffer: AudioBuffer,
  fileName: string,
  optionsInput: Partial<TranscriptionOptions>,
  onProgress?: (p: TranscriptionProgress) => void,
  existingNeuralCache?: NeuralInferenceCache | null
): Promise<RunTranscriptionOutput> {
  const options: TranscriptionOptions = {
    ...DEFAULT_TRANSCRIPTION_OPTIONS,
    ...optionsInput,
  };

  if (options.engine === 'neural') {
    if (existingNeuralCache && existingNeuralCache.fileName === fileName) {
      onProgress?.({ stage: 'decode', progress: 88, detail: '正在基于已缓存神经特征瞬时重解码...' });
      const result = decodeNeuralCache(existingNeuralCache, options);
      onProgress?.({
        stage: 'done',
        progress: 100,
        detail: `AI 神经重解码完成：识别 ${result.meta.totalNotes} 音符 · ${result.meta.detectedBpm} BPM`,
      });
      return { result: await finalizeMastering(result, audioBuffer, options.mode, onProgress), neuralCache: existingNeuralCache };
    }

    try {
      const { result, cache } = await transcribeWithNeuralModel(
        audioBuffer,
        fileName,
        options,
        onProgress
      );
      return { result: await finalizeMastering(result, audioBuffer, options.mode, onProgress), neuralCache: cache };
    } catch (err) {
      const reason = err instanceof Error ? err.message : '神经模型初始化受限';
      onProgress?.({
        stage: 'fallback',
        progress: 12,
        detail: `AI 模型加载回退 (${reason})，自动切换多分辨率 DSP 增强引擎...`,
      });
      const dspResult = await runDspTranscription(
        audioBuffer,
        fileName,
        { ...options, engine: 'dsp' },
        onProgress
      );
      const withMeta = {
        ...dspResult,
        meta: {
          ...dspResult.meta,
          fallbackReason: reason,
        },
      };
      return { result: await finalizeMastering(withMeta, audioBuffer, options.mode, onProgress) };
    }
  }

  const result = await runDspTranscription(audioBuffer, fileName, options, onProgress);
  return { result: await finalizeMastering(result, audioBuffer, options.mode, onProgress) };
}

/** Backwards-compatible wrapper returning TranscriptionResult directly */
export async function runAudioTranscription(
  audioBuffer: AudioBuffer,
  fileName: string,
  options: Partial<TranscriptionOptions>,
  onProgress?: (p: TranscriptionProgress) => void
): Promise<TranscriptionResult> {
  const out = await runAudioTranscriptionWithCache(audioBuffer, fileName, options, onProgress);
  return out.result;
}

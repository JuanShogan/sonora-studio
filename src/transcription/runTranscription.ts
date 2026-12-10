import { TranscriptionOptions, TranscriptionResult } from '../types/music';
import { transcribeAudioSamples, TranscriptionProgress } from './audioTranscriber';
import type { WorkerMessage, WorkerRequest } from './transcribeWorker';

/**
 * Runs DSP audio transcription inside a dedicated Web Worker (with graceful main-thread fallback).
 */
export function runAudioTranscription(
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
      options,
    };

    worker.postMessage(
      req,
      channels.map((c) => c.buffer)
    );
  });
}

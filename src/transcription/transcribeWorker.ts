import { TranscriptionOptions, TranscriptionResult } from '../types/music';
import { transcribeAudioSamples, TranscriptionProgress } from './audioTranscriber';

export interface WorkerRequest {
  channels: Float32Array[];
  sampleRate: number;
  fileName: string;
  options: Partial<TranscriptionOptions>;
}

export type WorkerMessage =
  | { type: 'progress'; payload: TranscriptionProgress }
  | { type: 'done'; payload: TranscriptionResult }
  | { type: 'error'; message: string };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  try {
    const { channels, sampleRate, fileName, options } = event.data;
    const result = transcribeAudioSamples(channels, sampleRate, fileName, options, (progress) => {
      const msg: WorkerMessage = { type: 'progress', payload: progress };
      self.postMessage(msg);
    });
    const doneMsg: WorkerMessage = { type: 'done', payload: result };
    self.postMessage(doneMsg);
  } catch (err) {
    const errMsg: WorkerMessage = {
      type: 'error',
      message: err instanceof Error ? err.message : '音频识别过程中发生未知错误',
    };
    self.postMessage(errMsg);
  }
};

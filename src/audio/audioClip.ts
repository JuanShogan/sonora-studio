import { AudioClipSource, ScoreProject, Track } from '../types/music';
import { createId } from '../utils/musicTheory';

/**
 * 原声轨（上传音频直接回放）的缓冲区登记与时间线换算。
 *
 * AudioBuffer 不能进 JSON 工程文件，因此只把元数据写进项目，
 * PCM 放在内存登记表里；工程另存 / 重开后原声轨需要重新导入音频。
 */

const buffers = new Map<string, AudioBuffer>();

export function registerAudioClipBuffer(clipId: string, buffer: AudioBuffer): void {
  buffers.set(clipId, buffer);
}

export function getAudioClipBuffer(clipId: string): AudioBuffer | null {
  return buffers.get(clipId) ?? null;
}

export function hasAudioClipBuffer(clipId: string): boolean {
  return buffers.has(clipId);
}

export function clearAudioClipBuffers(): void {
  buffers.clear();
}

/** 音频时长换算成拍数（不做时间伸缩：BPM 变化时音频速度不变，只改变对齐） */
export function audioClipBeats(durationSeconds: number, bpm: number): number {
  const safeBpm = bpm > 0 ? bpm : 120;
  return Math.max(0, durationSeconds) * (safeBpm / 60);
}

export function clipEndBeat(clip: AudioClipSource, bpm: number): number {
  const trim = Math.max(0, Math.min(clip.durationSeconds, clip.trimStartSec ?? 0));
  const playableSec = Math.max(0, clip.durationSeconds - trim);
  return Math.max(0, clip.startBeat) + audioClipBeats(playableSec, bpm);
}

/**
 * 从某个播放位置开始，这一段音频该怎么排：延迟多久、从音频的哪一秒开始、放多久。
 * 返回 null 表示这一轮完全不需要发声（已经播过 / 还没开始且不在前瞻窗口内）。
 */
export function clipPlaybackWindow(
  clip: AudioClipSource,
  fromBeat: number,
  bpm: number
): { whenOffsetSec: number; offsetSec: number; durationSec: number } | null {
  const secPerBeat = 60 / (bpm > 0 ? bpm : 120);
  const startBeat = Math.max(0, clip.startBeat);
  const trim = Math.max(0, Math.min(clip.durationSeconds, clip.trimStartSec ?? 0));
  const playableSec = Math.max(0, clip.durationSeconds - trim);
  const endBeat = startBeat + audioClipBeats(playableSec, bpm);
  const beat = Math.max(0, fromBeat);
  if (beat >= endBeat - 1e-6) return null;

  const relOffsetSec = Math.max(0, (beat - startBeat) * secPerBeat);
  const offsetSec = trim + relOffsetSec;
  const whenOffsetSec = Math.max(0, (startBeat - beat) * secPerBeat);
  const durationSec = Math.max(0, clip.durationSeconds - offsetSec);
  if (durationSec <= 0.005) return null;

  return { whenOffsetSec, offsetSec, durationSec };
}

/** 为一段上传音频建一条原声轨（默认钢琴占位，仅用于乐器预设与颜色） */
export function createAudioClipTrack(
  buffer: AudioBuffer,
  name: string,
  options: { startBeat?: number; trimStartSec?: number; gain?: number; color?: string } = {}
): Track {
  const clip: AudioClipSource = {
    id: createId('clip'),
    name,
    durationSeconds: buffer.duration,
    sampleRate: buffer.sampleRate,
    startBeat: Math.max(0, options.startBeat ?? 0),
    trimStartSec: options.trimStartSec && options.trimStartSec > 0.005 ? options.trimStartSec : undefined,
    gain: options.gain ?? 1,
  };

  return {
    id: createId('trk'),
    name: `原声 · ${name}`,
    kind: 'audio',
    audio: clip,
    instrument: 'grand_piano',
    color: options.color ?? '#0a0a0a',
    volume: 0.9,
    pan: 0,
    muted: false,
    solo: false,
    transpose: 0,
    notes: [],
  };
}

export function isAudioTrack(track: Track | null | undefined): boolean {
  return Boolean(track && (track.kind === 'audio' || track.audio));
}

/** 工程实际长度：取音符结束与所有原声轨结束的最大值 */
export function projectEndBeat(project: ScoreProject, notesOnlyBeats: number): number {
  let end = Math.max(0, notesOnlyBeats);
  for (const track of project.tracks) {
    if (track.audio) {
      end = Math.max(end, clipEndBeat(track.audio, project.bpm));
    }
  }
  return end;
}

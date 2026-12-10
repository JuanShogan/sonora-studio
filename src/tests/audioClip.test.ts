import { describe, expect, it, beforeEach } from 'vitest';
import {
  audioClipBeats,
  clearAudioClipBuffers,
  clipEndBeat,
  clipPlaybackWindow,
  createAudioClipTrack,
  getAudioClipBuffer,
  hasAudioClipBuffer,
  isAudioTrack,
  projectEndBeat,
  registerAudioClipBuffer,
} from '../audio/audioClip';
import { AudioClipSource, ScoreProject } from '../types/music';

function fakeBuffer(duration: number, sampleRate = 44100): AudioBuffer {
  return { duration, sampleRate } as unknown as AudioBuffer;
}

function clip(overrides: Partial<AudioClipSource> = {}): AudioClipSource {
  return {
    id: 'clip_1',
    name: 'take.wav',
    durationSeconds: 10,
    sampleRate: 44100,
    startBeat: 0,
    gain: 1,
    ...overrides,
  };
}

function project(tracks: ScoreProject['tracks'], bpm = 120): ScoreProject {
  return {
    id: 'p',
    title: 't',
    bpm,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 0, mode: 'major' },
    tracks,
  };
}

describe('Audio clip buffer registry', () => {
  beforeEach(() => clearAudioClipBuffers());

  it('stores and resolves buffers by clip id', () => {
    registerAudioClipBuffer('clip_1', fakeBuffer(3));
    expect(hasAudioClipBuffer('clip_1')).toBe(true);
    expect(getAudioClipBuffer('clip_1')?.duration).toBe(3);
    expect(getAudioClipBuffer('missing')).toBeNull();
  });

  it('forgets everything on clear', () => {
    registerAudioClipBuffer('a', fakeBuffer(1));
    clearAudioClipBuffers();
    expect(hasAudioClipBuffer('a')).toBe(false);
  });
});

describe('Audio clip beat math', () => {
  it('converts seconds to beats at the current tempo', () => {
    expect(audioClipBeats(10, 120)).toBe(20);
    expect(audioClipBeats(10, 60)).toBe(10);
    expect(audioClipBeats(0, 999)).toBe(0);
    // 非法 BPM 兜底 120
    expect(audioClipBeats(2, 0)).toBe(4);
  });

  it('computes where a clip ends on the timeline', () => {
    expect(clipEndBeat(clip(), 120)).toBe(20);
    expect(clipEndBeat(clip({ startBeat: 6 }), 120)).toBe(26);
  });

  it('schedules a clip from the very start', () => {
    const win = clipPlaybackWindow(clip(), 0, 120);
    expect(win).toEqual({ whenOffsetSec: 0, offsetSec: 0, durationSec: 10 });
  });

  it('drops the already played part when starting mid-clip', () => {
    const win = clipPlaybackWindow(clip(), 4, 120);
    expect(win?.offsetSec).toBeCloseTo(2, 6);
    expect(win?.durationSec).toBeCloseTo(8, 6);
    expect(win?.whenOffsetSec).toBe(0);
  });

  it('delays a clip that starts later than the playhead', () => {
    const win = clipPlaybackWindow(clip({ startBeat: 8 }), 0, 120);
    expect(win).toEqual({ whenOffsetSec: 4, offsetSec: 0, durationSec: 10 });
  });

  it('applies trimStartSec cleanly to align original audio with beat 0 of transcribed score', () => {
    const trimmed = clip({ durationSeconds: 10, trimStartSec: 1.5 });
    // Playable duration is 8.5s @ 120 BPM = 17 beats
    expect(clipEndBeat(trimmed, 120)).toBeCloseTo(17, 6);
    const winStart = clipPlaybackWindow(trimmed, 0, 120);
    expect(winStart).toEqual({ whenOffsetSec: 0, offsetSec: 1.5, durationSec: 8.5 });
    const winMid = clipPlaybackWindow(trimmed, 4, 120);
    expect(winMid?.offsetSec).toBeCloseTo(3.5, 6);
    expect(winMid?.durationSec).toBeCloseTo(6.5, 6);
  });

  it('returns null when the playhead is past the clip end', () => {
    expect(clipPlaybackWindow(clip(), 20, 120)).toBeNull();
    expect(clipPlaybackWindow(clip(), 99, 120)).toBeNull();
  });
});

describe('Original-audio tracks in a project', () => {
  it('builds a muted-note free audio track', () => {
    const track = createAudioClipTrack(fakeBuffer(6.5, 48000), '我的伴奏.wav');
    expect(track.kind).toBe('audio');
    expect(track.audio?.durationSeconds).toBe(6.5);
    expect(track.audio?.sampleRate).toBe(48000);
    expect(track.notes).toHaveLength(0);
    expect(track.name).toContain('原声');
    expect(isAudioTrack(track)).toBe(true);
  });

  it('does not treat instrument tracks as audio', () => {
    const track = createAudioClipTrack(fakeBuffer(1), 'x.wav');
    expect(isAudioTrack({ ...track, kind: 'instrument', audio: undefined })).toBe(false);
    expect(isAudioTrack(null)).toBe(false);
  });

  it('extends the project length to cover the longest audio clip', () => {
    const track = createAudioClipTrack(fakeBuffer(30), 'long.wav');
    const proj = project([
      { ...track, audio: { ...track.audio!, startBeat: 8 } },
    ]);
    // 30s @120bpm = 60 拍，起点 8 → 结束 68
    expect(projectEndBeat(proj, 16)).toBe(68);
  });

  it('keeps the note length when it is longer than every clip', () => {
    const proj = project([createAudioClipTrack(fakeBuffer(1), 'short.wav')]);
    expect(projectEndBeat(proj, 64)).toBe(64);
  });
});

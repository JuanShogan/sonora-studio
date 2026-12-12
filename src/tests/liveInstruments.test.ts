import { describe, expect, it } from 'vitest';
import { ScoreProject } from '../types/music';
import { collectLiveTrackStates, summarizeLiveInstruments } from '../utils/liveInstruments';

const sampleProject: ScoreProject = {
  id: 'p_live',
  title: 'Live Test',
  bpm: 120,
  timeSignature: { numerator: 4, denominator: 4 },
  keySignature: { tonic: 0, mode: 'major' },
  tracks: [
    {
      id: 't_mel',
      name: '主旋律轨',
      instrument: 'pop_female_vocal',
      color: '#ec4899',
      volume: 0.9,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [
        { id: 'n1', midi: 69, startBeat: 0, durationBeats: 2, velocity: 0.85 }, // A4
        { id: 'n2', midi: 72, startBeat: 4, durationBeats: 2, velocity: 0.9 }, // C5
      ],
    },
    {
      id: 't_gtr',
      name: '和声吉他轨',
      instrument: 'fingerstyle_guitar',
      color: '#ea580c',
      volume: 0.8,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [
        { id: 'g1', midi: 60, startBeat: 0, durationBeats: 1, velocity: 0.7 }, // C4
        { id: 'g2', midi: 64, startBeat: 0, durationBeats: 1, velocity: 0.7 }, // E4
      ],
    },
    {
      id: 't_drm',
      name: '909 鼓组',
      instrument: 'drum_edm_909',
      color: '#06b6d4',
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [
        { id: 'd1', midi: 36, startBeat: 0, durationBeats: 0.25, velocity: 0.95 }, // 909 Kick
        { id: 'd2', midi: 39, startBeat: 2, durationBeats: 0.25, velocity: 0.85 }, // 909 Clap
      ],
    },
  ],
};

describe('Live instrument playback telemetry', () => {
  it('identifies active instruments, pitched note labels, and drum pad labels at each beat', () => {
    const atBeat0 = summarizeLiveInstruments(sampleProject, 0.05, true);
    expect(atBeat0.soundingTracks).toHaveLength(3);
    expect(atBeat0.headline).toContain('流行清澈女声');
    expect(atBeat0.headline).toContain('指弹原声吉他');
    expect(atBeat0.headline).toContain('TR-909 电音舞曲鼓组');

    const vocal = atBeat0.tracks.find((t) => t.trackId === 't_mel')!;
    expect(vocal.isSounding).toBe(true);
    expect(vocal.activeLabels).toEqual(['A4']);
    expect(vocal.intensity).toBeGreaterThan(0.5);

    const gtr = atBeat0.tracks.find((t) => t.trackId === 't_gtr')!;
    expect(gtr.activeLabels).toEqual(['E4', 'C4']);

    const drum = atBeat0.tracks.find((t) => t.trackId === 't_drm')!;
    expect(drum.isSounding).toBe(true);
    expect(drum.activeLabels).toEqual(['909 Kick']);

    // At beat 2.05 only the 909 Clap is sounding
    const atBeat2 = summarizeLiveInstruments(sampleProject, 2.05, true);
    expect(atBeat2.soundingTracks).toHaveLength(1);
    expect(atBeat2.headline).toBe('TR-909 电音舞曲鼓组');
    expect(atBeat2.soundingTracks[0].activeLabels).toEqual(['909 Clap']);
  });

  it('deduplicates identical instruments across multi-track solo arrangements and respects mute/solo', () => {
    const soloPianoProj: ScoreProject = {
      ...sampleProject,
      tracks: [
        { ...sampleProject.tracks[0], instrument: 'felt_piano' },
        { ...sampleProject.tracks[1], instrument: 'felt_piano' },
      ],
    };
    const summary = summarizeLiveInstruments(soloPianoProj, 0.1, true);
    expect(summary.uniqueSoundingInstruments).toHaveLength(1);
    expect(summary.headline).toBe('毡布柔音钢琴');
    expect(summary.subline).toContain('2 轨合奏中');

    // Muting a track stops it from lighting up
    const mutedProj: ScoreProject = {
      ...sampleProject,
      tracks: sampleProject.tracks.map((t) => (t.id === 't_mel' ? { ...t, muted: true } : t)),
    };
    const mutedStates = collectLiveTrackStates(mutedProj, 0.1, true);
    expect(mutedStates[0].isAudible).toBe(false);
    expect(mutedStates[0].isSounding).toBe(false);

    // Rest gap shows idle state cleanly
    const restSummary = summarizeLiveInstruments(sampleProject, 3.2, true);
    expect(restSummary.soundingTracks).toHaveLength(0);
    expect(restSummary.headline).toContain('休止');
  });

  it('tracks audio clip playback window accurately when playing', () => {
    const withAudio: ScoreProject = {
      ...sampleProject,
      tracks: [
        ...sampleProject.tracks,
        {
          id: 't_audio',
          name: '原声轨',
          kind: 'audio',
          audio: {
            id: 'clip1',
            name: 'song.mp3',
            durationSeconds: 10,
            sampleRate: 44100,
            startBeat: 0,
            trimStartSec: 1,
            gain: 1,
          },
          instrument: 'grand_piano',
          color: '#16a34a',
          volume: 0.8,
          pan: 0,
          muted: false,
          solo: false,
          transpose: 0,
          notes: [],
        },
      ],
    };
    // 9s playable at 120 BPM = 18 beats
    const statesInside = collectLiveTrackStates(withAudio, 10, true);
    expect(statesInside.find((t) => t.trackId === 't_audio')?.isSounding).toBe(true);

    const statesOutside = collectLiveTrackStates(withAudio, 20, true);
    expect(statesOutside.find((t) => t.trackId === 't_audio')?.isSounding).toBe(false);
  });
});

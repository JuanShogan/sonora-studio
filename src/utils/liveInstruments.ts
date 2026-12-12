import { isAudioTrack } from '../audio/audioClip';
import { CATEGORY_META, getDrumPadsForInstrument, INSTRUMENT_MAP } from '../data/instruments';
import { InstrumentId, ScoreProject } from '../types/music';
import { midiToNoteName } from './musicTheory';

export interface LiveTrackInstrumentState {
  trackId: string;
  trackName: string;
  instrument: InstrumentId;
  instrumentName: string;
  englishName: string;
  shortLabel: string;
  categoryLabel: string;
  accentColor: string;
  trackColor: string;
  isPercussion: boolean;
  isAudioClip: boolean;
  isMuted: boolean;
  isAudible: boolean;
  isSounding: boolean;
  activeMidis: number[];
  activeLabels: string[];
  intensity: number; // 0..1 live visual level
}

export interface LiveInstrumentSummary {
  tracks: LiveTrackInstrumentState[];
  soundingTracks: LiveTrackInstrumentState[];
  uniqueSoundingInstruments: {
    instrument: InstrumentId;
    name: string;
    shortLabel: string;
    accentColor: string;
    categoryLabel: string;
    trackCount: number;
    isAudioClip: boolean;
  }[];
  headline: string;
  subline: string;
}

/**
 * Pure helper computing, at an exact beat instant, which tracks & instruments are
 * currently sounding, what pitches/drum pieces they are playing, and their live intensity.
 */
export function collectLiveTrackStates(
  project: ScoreProject,
  currentBeat: number,
  isPlaying: boolean,
  options: { includeAudioClips?: boolean } = {}
): LiveTrackInstrumentState[] {
  const includeAudioClips = options.includeAudioClips ?? true;
  const hasSolo = project.tracks.some((t) => t.solo);
  const secPerBeat = 60 / Math.max(40, project.bpm || 110);

  return project.tracks.map((track) => {
    const audioClip = isAudioTrack(track);
    const isAudible = !track.muted && (!hasSolo || track.solo);

    if (audioClip && track.audio) {
      const startBeat = track.audio.startBeat ?? 0;
      const trimSec = Math.max(0, track.audio.trimStartSec ?? 0);
      const playableBeats = Math.max(0, track.audio.durationSeconds - trimSec) / secPerBeat;
      const sounding =
        includeAudioClips &&
        isPlaying &&
        isAudible &&
        currentBeat >= startBeat - 0.02 &&
        currentBeat < startBeat + playableBeats;
      const pulse = sounding ? 0.52 + 0.18 * Math.sin(currentBeat * Math.PI * 2) : 0;
      return {
        trackId: track.id,
        trackName: track.name,
        instrument: track.instrument,
        instrumentName: '原声参考轨',
        englishName: 'Original Audio',
        shortLabel: '原声轨',
        categoryLabel: '原声音频',
        accentColor: '#16a34a',
        trackColor: track.color,
        isPercussion: false,
        isAudioClip: true,
        isMuted: track.muted,
        isAudible,
        isSounding: sounding,
        activeMidis: [],
        activeLabels: sounding ? ['原声同步'] : [],
        intensity: sounding ? Math.max(0.25, Math.min(1, pulse * Math.max(0.35, track.volume))) : 0,
      };
    }

    const inst = INSTRUMENT_MAP[track.instrument];
    const isPercussion = Boolean(inst?.isPercussion);
    const categoryLabel = inst ? CATEGORY_META[inst.category].label : '乐器';
    const minVisualHold = isPercussion ? 0.28 : 0.18;

    const activeMidiSet = new Set<number>();
    let maxIntensity = 0;

    if (isPlaying && isAudible) {
      for (const n of track.notes) {
        const span = Math.max(minVisualHold, n.durationBeats);
        if (currentBeat >= n.startBeat - 0.015 && currentBeat < n.startBeat + span) {
          const pitch = n.midi + (isPercussion ? 0 : track.transpose);
          activeMidiSet.add(pitch);
          const age = Math.max(0, (currentBeat - n.startBeat) / span);
          const env = 1 - age * (isPercussion ? 0.72 : 0.48);
          const level = Math.min(1, Math.max(0.18, n.velocity * Math.max(0.35, track.volume) * env));
          if (level > maxIntensity) maxIntensity = level;
        }
      }
    }

    const activeMidis = [...activeMidiSet].sort((a, b) => (isPercussion ? a - b : b - a));
    let activeLabels: string[] = [];
    if (activeMidis.length > 0) {
      if (isPercussion) {
        const padMap = new Map(getDrumPadsForInstrument(track.instrument).map((p) => [p.midi, p.shortName]));
        activeLabels = activeMidis.slice(0, 3).map((m) => padMap.get(m) ?? `鼓件 ${m}`);
      } else {
        activeLabels = activeMidis.slice(0, 3).map((m) => midiToNoteName(m));
      }
    }

    return {
      trackId: track.id,
      trackName: track.name,
      instrument: track.instrument,
      instrumentName: inst?.name ?? track.instrument,
      englishName: inst?.englishName ?? track.instrument,
      shortLabel: inst?.shortLabel ?? inst?.name ?? track.instrument,
      categoryLabel,
      accentColor: inst?.accentColor ?? track.color,
      trackColor: track.color,
      isPercussion,
      isAudioClip: false,
      isMuted: track.muted,
      isAudible,
      isSounding: activeMidis.length > 0,
      activeMidis,
      activeLabels,
      intensity: maxIntensity,
    };
  });
}

export function summarizeLiveInstruments(
  project: ScoreProject,
  currentBeat: number,
  isPlaying: boolean,
  options: { includeAudioClips?: boolean } = {}
): LiveInstrumentSummary {
  const tracks = collectLiveTrackStates(project, currentBeat, isPlaying, options);
  const soundingTracks = tracks.filter((t) => t.isSounding);

  const uniqueMap = new Map<
    string,
    {
      instrument: InstrumentId;
      name: string;
      shortLabel: string;
      accentColor: string;
      categoryLabel: string;
      trackCount: number;
      isAudioClip: boolean;
    }
  >();

  for (const t of soundingTracks) {
    const key = t.isAudioClip ? '__audio__' : t.instrument;
    const prev = uniqueMap.get(key);
    if (prev) {
      prev.trackCount += 1;
    } else {
      uniqueMap.set(key, {
        instrument: t.instrument,
        name: t.instrumentName,
        shortLabel: t.shortLabel,
        accentColor: t.accentColor,
        categoryLabel: t.categoryLabel,
        trackCount: 1,
        isAudioClip: t.isAudioClip,
      });
    }
  }

  const uniqueSoundingInstruments = [...uniqueMap.values()];

  // Build concise human-readable headline & subline
  let headline = '待机中';
  let subline = '';
  const melodicConfigured = tracks.filter((t) => !t.isAudioClip);

  if (isPlaying) {
    if (uniqueSoundingInstruments.length > 0) {
      const synthSounding = uniqueSoundingInstruments.filter((u) => !u.isAudioClip);
      const displayList = synthSounding.length > 0 ? synthSounding : uniqueSoundingInstruments;
      headline = displayList.map((u) => u.name).slice(0, 3).join(' + ');
      if (displayList.length > 3) {
        headline += ` 等 ${displayList.length} 种`;
      }
      const hasAudio = uniqueSoundingInstruments.some((u) => u.isAudioClip);
      subline =
        synthSounding.length === 1 && synthSounding[0].trackCount > 1
          ? `${synthSounding[0].trackCount} 轨合奏中${hasAudio ? ' · 含原声参考' : ''}`
          : `${soundingTracks.length} / ${tracks.length} 轨正在发声`;
    } else {
      headline = '间奏 / 休止中';
      const uniqueCfg = [...new Set(melodicConfigured.map((t) => t.shortLabel))];
      subline = uniqueCfg.length > 0 ? `已配器：${uniqueCfg.slice(0, 3).join(' · ')}` : '等待音符进入';
    }
  } else {
    const uniqueCfg = [...new Set(melodicConfigured.map((t) => t.instrumentName))];
    headline = uniqueCfg.length > 0 ? uniqueCfg.slice(0, 2).join(' · ') : '暂无乐器轨';
    if (uniqueCfg.length > 2) headline += ` 等 ${uniqueCfg.length} 种`;
    subline = `点击播放实时查看各声部发声乐器（共 ${tracks.length} 轨）`;
  }

  return {
    tracks,
    soundingTracks,
    uniqueSoundingInstruments,
    headline,
    subline,
  };
}

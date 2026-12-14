import { scheduleInstrumentNote } from '../audio/instrumentSynth';
import { INSTRUMENT_MAP } from '../data/instruments';
import type { InstrumentId, Track, TranscriptionResult } from '../types/music';
import { downmixAndResample, fftRadix2, getHannWindow } from './fft';

const RATE = 22050;
const SIZE = 2048;

// Preserve timing: each row is an independent ~93 ms Hann window. Comparing
// a single averaged spectrum loses both the attacks and the voice assignment.
function fingerprint(samples: Float32Array) {
  const win = getHannWindow(SIZE);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const bins = 384;
  const rows = Math.max(0, 1 + Math.floor((samples.length - SIZE) / (SIZE / 2)));
  const out = new Float32Array(rows * bins);
  for (let row = 0; row < rows; row++) {
    im.fill(0);
    for (let i = 0; i < SIZE; i++) re[i] = samples[row * SIZE / 2 + i] * win[i];
    fftRadix2(re, im);
    for (let k = 1; k < bins; k++) out[row * bins + k] = Math.hypot(re[k], im[k]);
  }
  return out;
}

function dot(a: Float32Array, b: Float32Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

interface Candidate {
  instrument: InstrumentId;
  data: Float32Array;
}

export function rankCandidates(target: Float32Array, candidates: Candidate[]) {
  const norm = Math.sqrt(dot(target, target));
  return candidates.map(candidate => {
    const energy = dot(candidate.data, candidate.data);
    const cross = dot(candidate.data, target);
    return {
      ...candidate,
      gain: energy > 0 ? Math.max(0, cross / energy) : 0,
      score: energy > 0 && norm > 0 ? cross / (Math.sqrt(energy) * norm) : 0,
    };
  }).sort((a, b) => b.score - a.score);
}

async function render(track: Track, instrument: InstrumentId, length: number, beat: number) {
  const ctx = new OfflineAudioContext(1, length, RATE);
  for (const n of track.notes) {
    if (n.startBeat * beat >= ctx.length / RATE) continue;
    scheduleInstrumentNote(ctx, ctx.destination, null, {
      instrument, midi: n.midi, startTime: n.startBeat * beat,
      durationSec: Math.max(0.08, n.durationBeats * beat),
      velocity: n.velocity, volume: track.volume, pan: track.pan,
    });
  }
  return { instrument, data: fingerprint((await ctx.startRendering()).getChannelData(0)) };
}

/** Fit dry, note-only renders against a short source excerpt. No PCM is retained. */
export async function matchRenderedVoices(result: TranscriptionResult, source: AudioBuffer) {
  if (typeof OfflineAudioContext === 'undefined') return result;
  const { project, meta } = result;
  const beat = 60 / project.bpm;
  const start = Math.round((meta.audioTrimStartSec ?? 0) * source.sampleRate);
  const end = Math.min(source.length, start + 6 * source.sampleRate);
  if (end - start < source.sampleRate) return result;
  const channels = Array.from({ length: source.numberOfChannels },
    (_, i) => source.getChannelData(i).subarray(start, end));
  const mono = downmixAndResample(channels, source.sampleRate, RATE);
  const target = fingerprint(mono);
  const tracks = [...project.tracks];
  const hints = [...meta.detectedInstrumentHints];
  const groups = [];
  for (const [idx, track] of tracks.entries()) {
    const hint = hints[idx];
    if (!hint || track.audio || INSTRUMENT_MAP[track.instrument].isPercussion) continue;
    const notes = track.notes.filter(n => n.startBeat * beat < mono.length / RATE);
    if (notes.length < 3 || notes.length > 64) continue;
    const ids = new Set<InstrumentId>([track.instrument, ...(hint.alternatives ?? []),
      'grand_piano', 'acoustic_guitar']);
    if (notes.some(n => n.midi < 48)) {
      ids.add('electric_bass');
      ids.add('pick_bass');
    }
    const candidates: Candidate[] = [];
    for (const id of ids) {
      candidates.push(await render({ ...track, notes }, id, mono.length, beat));
    }
    groups.push({ idx, candidates, estimate: new Float32Array(target.length) });
  }

  // Coordinate descent. Subtract the other voices before comparing a track
  // so that a prominent lead does not also determine the accompaniment.
  const residual = target.slice();
  const fits = new Map<number, ReturnType<typeof rankCandidates>>();
  for (let pass = 0; pass < 3; pass++) {
    for (const { idx, candidates, estimate } of groups) {
      for (let i = 0; i < residual.length; i++) residual[i] += estimate[i];
      const ranked = rankCandidates(residual, candidates);
      const best = ranked[0];
      for (let i = 0; i < residual.length; i++) {
        estimate[i] = best.gain * best.data[i];
        residual[i] -= estimate[i];
      }
      if (pass < 2) continue;
      fits.set(idx, ranked);
    }
  }

  // Gains share the same unknown input level. Normalize across voices,
  // cap attenuation and retain the original balance for uncertain matches.
  const reference = Math.max(0, ...Array.from(fits.values(), ([best]) => best.gain));
  for (const [idx, ranked] of fits) {
    const hint = hints[idx];
    const track = tracks[idx];
    const [best, runnerUp] = ranked;
    const margin = best.score - runnerUp.score;
    const usable = best.score >= 0.5 || (best.score >= 0.35 && margin >= 0.1);
    const instrument = usable ? best.instrument : track.instrument;
    const alternatives = ranked.map(c => c.instrument).filter(id => id !== instrument);
    const volumes: Partial<Record<InstrumentId, number>> = {};
    if (usable && reference > 0 && groups.length > 1) {
      for (const c of ranked) {
        if (c.score < 0.3) continue;
        volumes[c.instrument] = track.volume * Math.max(0.3, Math.min(1, c.gain / reference));
      }
    }
    tracks[idx] = { ...track, instrument, volume: volumes[instrument] ?? track.volume };
    hints[idx] = {
      ...hint, instrument, alternatives, volumes, initialVolume: track.volume,
      reason: usable && margin >= 0.04
        ? '按本轨音符离线试奏后推荐，可点选其他音色比较。'
        : '音色待确认，可点击候选试听本段乐谱。',
    };
  }
  return { ...result, project: { ...project, tracks }, meta: { ...meta, detectedInstrumentHints: hints } };
}

import { InstrumentId } from '../types/music';
import { midiToFreq } from '../utils/musicTheory';
import { renderKarplusStrongBuffer } from './karplusStrong';
import { triggerPercussionVoice } from './percussionSynth';

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const waveCaches = new Map<string, WeakMap<BaseAudioContext, PeriodicWave>>();
const distortionCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseBufferCache.get(ctx);
  if (existing) return existing;
  const len = Math.floor(ctx.sampleRate * 1.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBufferCache.set(ctx, buf);
  return buf;
}

function getCachedPeriodicWave(
  ctx: BaseAudioContext,
  key: string,
  imagArr: number[]
): PeriodicWave {
  let ctxMap = waveCaches.get(key);
  if (!ctxMap) {
    ctxMap = new WeakMap();
    waveCaches.set(key, ctxMap);
  }
  const existing = ctxMap.get(ctx);
  if (existing) return existing;
  const real = new Float32Array(imagArr.length);
  const imag = new Float32Array(imagArr);
  const wave = ctx.createPeriodicWave(real, imag);
  ctxMap.set(ctx, wave);
  return wave;
}

function getClarinetWave(ctx: BaseAudioContext): PeriodicWave {
  return getCachedPeriodicWave(ctx, 'clarinet', [0, 1.0, 0.06, 0.72, 0.04, 0.42, 0.03, 0.22, 0.02, 0.11, 0.01, 0.05]);
}

function getHammondWave(ctx: BaseAudioContext): PeriodicWave {
  // Classic Hammond B3 888400008 drawbar registration
  return getCachedPeriodicWave(ctx, 'hammond', [0, 1.0, 0.86, 0.62, 0.42, 0.05, 0.24, 0.02, 0.28, 0.02, 0.12]);
}

function getPipeOrganWave(ctx: BaseAudioContext): PeriodicWave {
  // Cathedral Principal 8' + Octave 4' + Twelfth + Fifteenth + Mixture
  return getCachedPeriodicWave(ctx, 'pipe_organ', [0, 1.0, 0.78, 0.56, 0.62, 0.28, 0.4, 0.16, 0.34, 0.14, 0.2, 0.1, 0.16]);
}

function getOboeWave(ctx: BaseAudioContext): PeriodicWave {
  // Double-reed nasal harmonic peak around 3rd-5th partial
  return getCachedPeriodicWave(ctx, 'oboe', [0, 0.58, 0.82, 1.0, 0.76, 0.52, 0.34, 0.22, 0.14, 0.08]);
}

function getSaxWave(ctx: BaseAudioContext): PeriodicWave {
  // Conical single-reed sax spectrum (rich warm 1st..5th harmonics)
  return getCachedPeriodicWave(ctx, 'sax', [0, 1.0, 0.78, 0.64, 0.44, 0.3, 0.2, 0.13, 0.08, 0.05]);
}

function getShengWave(ctx: BaseAudioContext): PeriodicWave {
  // Pure Chinese free-reed pipe spectrum
  return getCachedPeriodicWave(ctx, 'sheng', [0, 1.0, 0.54, 0.42, 0.2, 0.26, 0.1, 0.08]);
}

function getPulse25Wave(ctx: BaseAudioContext): PeriodicWave {
  // Authentic NES/GameBoy 25% duty cycle pulse wave
  const imag: number[] = [0];
  for (let n = 1; n <= 20; n++) {
    imag.push((2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25));
  }
  return getCachedPeriodicWave(ctx, 'pulse25', imag);
}

function getWarmStringsWave(ctx: BaseAudioContext): PeriodicWave {
  // Natural bowed orchestral string spectrum: rich warm low harmonics, smooth roll-off eliminating organ buzz
  return getCachedPeriodicWave(ctx, 'warm_strings', [
    0, 1.0, 0.68, 0.44, 0.28, 0.18, 0.12, 0.075, 0.048, 0.03, 0.018, 0.011, 0.006,
  ]);
}

function getCinemaBrassWave(ctx: BaseAudioContext): PeriodicWave {
  // Hollywood orchestral French horn / low brass spectrum: muscular 1..5 harmonics, silky upper roll-off
  return getCachedPeriodicWave(ctx, 'cinema_brass', [
    0, 1.0, 0.86, 0.64, 0.42, 0.26, 0.15, 0.085, 0.045, 0.022, 0.01,
  ]);
}

function getCinematicVocalWave(ctx: BaseAudioContext): PeriodicWave {
  // Warm glottal pulse wave for expressive lament vocals & symphonic choir (no buzzy sawtooth edge)
  return getCachedPeriodicWave(ctx, 'cinema_vocal', [
    0, 1.0, 0.64, 0.36, 0.2, 0.11, 0.06, 0.032, 0.016, 0.008,
  ]);
}

function getSoftDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const cached = distortionCurveCache.get(amount);
  if (cached) return cached;
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Slight tube asymmetry for richer even harmonics
    const shaped = ((1 + amount) * x) / (1 + amount * Math.abs(x));
    curve[i] = Math.max(-1, Math.min(1, shaped + 0.06 * x * x));
  }
  distortionCurveCache.set(amount, curve);
  return curve;
}

export interface SynthNoteParams {
  instrument: InstrumentId;
  midi: number;
  startTime: number;
  durationSec: number;
  velocity: number; // 0.05..1
  volume?: number; // 0..1
  pan?: number; // -1..1
}

export interface LiveNoteHandle {
  stop: (releaseTime?: number) => void;
}

const REVERB_MAP: Record<InstrumentId, number> = {
  grand_piano: 0.26,
  felt_piano: 0.34,
  harpsichord: 0.24,
  celesta: 0.42,
  pipe_organ: 0.52,
  violin: 0.36,
  viola: 0.34,
  cello: 0.32,
  string_ensemble: 0.44,
  pizzicato_strings: 0.32,
  flute: 0.34,
  clarinet: 0.28,
  oboe: 0.32,
  bassoon: 0.28,
  trumpet: 0.3,
  french_horn: 0.38,
  trombone: 0.32,
  tuba: 0.24,
  brass_section: 0.36,
  harp: 0.38,
  marimba: 0.22,
  xylophone: 0.24,
  vibraphone: 0.38,
  music_box: 0.42,
  tubular_bells: 0.54,
  timpani: 0.34,
  electric_piano: 0.24,
  wurlitzer_ep: 0.22,
  clavinet: 0.16,
  acoustic_guitar: 0.22,
  twelve_string_guitar: 0.28,
  nylon_guitar: 0.26,
  electric_guitar: 0.2,
  jazz_guitar: 0.24,
  overdrive_guitar: 0.22,
  metal_guitar: 0.18,
  ukulele: 0.2,
  banjo: 0.18,
  mandolin: 0.24,
  electric_bass: 0.06,
  slap_bass: 0.08,
  upright_bass: 0.12,
  harmonica: 0.28,
  alto_sax: 0.3,
  tenor_sax: 0.32,
  hammond_organ: 0.24,
  accordion: 0.26,
  drum_kit: 0.14,
  guzheng: 0.36,
  guqin: 0.38,
  pipa: 0.24,
  zhongruan: 0.26,
  yangqin: 0.3,
  dizi: 0.35,
  xiao: 0.44,
  shakuhachi: 0.44,
  hulusi: 0.36,
  bawu: 0.34,
  suona: 0.28,
  sheng: 0.34,
  erhu: 0.36,
  matouqin: 0.38,
  pan_flute: 0.44,
  ocarina: 0.4,
  sitar: 0.38,
  bianzhong: 0.46,
  tanggu: 0.26,
  kalimba: 0.36,
  handpan: 0.46,
  steel_drums: 0.26,
  latin_percussion: 0.18,
  lead_vocal_soprano: 0.38,
  lead_vocal_tenor: 0.34,
  choir_pad: 0.56,
  lofi_keys: 0.3,
  synth_lead: 0.22,
  synth_supersaw: 0.22,
  synth_pluck: 0.28,
  synth_brass: 0.28,
  synth_pad: 0.44,
  synth_warm_pad: 0.5,
  glass_pad: 0.56,
  synth_fm_bell: 0.42,
  synth_sub_bass: 0.05,
  synth_reese_bass: 0.1,
  synth_acid_bass: 0.12,
  chiptune_lead: 0.14,
  drum_808: 0.12,
  // ===== Extended Timbres =====
  soft_string_pad: 0.55,
  analog_string_machine: 0.46,
  choir_aah: 0.58,
  vocal_oh_pad: 0.6,
  bowed_glass: 0.52,
  tape_piano: 0.34,
  rhodes_pad: 0.42,
  bass_flute: 0.4,
  duduk: 0.42,
  bansuri: 0.42,
  hammered_dulcimer: 0.38,
  autoharp: 0.4,
  harp_harmonics: 0.5,
  singing_bowl: 0.6,
  waterphone: 0.6,
  wind_chimes: 0.5,
  kalimba_soft: 0.34,
  ambient_drone: 0.62,
  dark_pad: 0.58,
  sub_drone: 0.08,
  // ===== Expanded Genre & World Timbres (38) =====
  bright_pop_piano: 0.25,
  upright_piano: 0.28,
  honky_tonk_piano: 0.22,
  dx7_ep: 0.3,
  fingerstyle_guitar: 0.26,
  chorus_electric_guitar: 0.32,
  crunch_guitar: 0.2,
  muted_guitar: 0.14,
  pick_bass: 0.08,
  fretless_bass: 0.14,
  bass_808_glide: 0.06,
  pop_female_vocal: 0.36,
  pop_male_vocal: 0.34,
  vocal_alto_hum: 0.38,
  vocal_chop_lead: 0.36,
  chamber_strings: 0.38,
  staccato_strings: 0.3,
  contrabass: 0.26,
  piccolo: 0.36,
  english_horn: 0.36,
  muted_trumpet: 0.26,
  soprano_sax: 0.34,
  glockenspiel: 0.44,
  bandoneon: 0.3,
  koto: 0.34,
  shamisen: 0.24,
  oud: 0.32,
  bagpipes: 0.34,
  irish_whistle: 0.38,
  future_bass_chord: 0.34,
  phonk_cowbell: 0.18,
  synth_arp_bell: 0.38,
  synth_moog_bass: 0.08,
  chiptune_square: 0.12,
  drum_edm_909: 0.14,
  drum_jazz_brush: 0.2,
  drum_lofi_vinyl: 0.18,
  drum_orchestral_taiko: 0.34,
  // ===== Epic Chinese Symphonic & Cinematic Timbres (6) =====
  jinghu: 0.44,
  war_horn: 0.56,
  cinematic_braam: 0.48,
  epic_choir: 0.58,
  hybrid_epic_bass: 0.16,
  chinese_war_drums: 0.44,
  // ===== Modern Warfare Middle Eastern & Tactical Industrial Timbres (5) =====
  kamancheh: 0.72,
  mizmar: 0.62,
  electric_cello: 0.44,
  tactical_pulse_synth: 0.34,
  drum_industrial_war: 0.56,
};

function createTrackOutput(
  ctx: BaseAudioContext,
  destination: AudioNode,
  reverbSend: AudioNode | null,
  volume: number,
  pan: number,
  reverbAmount: number
): GainNode {
  const input = ctx.createGain();
  input.gain.value = Math.max(0.001, volume);

  let finalNode: AudioNode = input;
  if (typeof ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.005) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    input.connect(panner);
    finalNode = panner;
  }

  finalNode.connect(destination);
  if (reverbSend && reverbAmount > 0.001) {
    const send = ctx.createGain();
    send.gain.value = reverbAmount;
    finalNode.connect(send);
    send.connect(reverbSend);
  }
  return input;
}

/**
 * Schedules a single expressive note of any of the 53 instruments on any BaseAudioContext.
 * Returns a stop() handle for live interactive key-up release.
 */
export function scheduleInstrumentNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  reverbSend: AudioNode | null,
  params: SynthNoteParams
): LiveNoteHandle {
  const { instrument, midi, startTime, durationSec, velocity, volume = 0.85, pan = 0 } = params;
  const t = Math.max(ctx.currentTime, startTime);
  const vel = Math.max(0.06, Math.min(1, velocity));
  const freq = midiToFreq(midi);
  const dur = Math.max(0.06, durationSec);

  // Subtle stereo width for keyboard & mallet instruments based on pitch
  const effectivePan =
    instrument === 'grand_piano' ||
    instrument === 'bright_pop_piano' ||
    instrument === 'upright_piano' ||
    instrument === 'honky_tonk_piano' ||
    instrument === 'dx7_ep' ||
    instrument === 'felt_piano' ||
    instrument === 'harpsichord' ||
    instrument === 'marimba' ||
    instrument === 'celesta' ||
    instrument === 'glockenspiel'
      ? Math.max(-1, Math.min(1, pan + ((midi - 60) / 48) * 0.28))
      : pan;

  const trackOut = createTrackOutput(
    ctx,
    destination,
    reverbSend,
    volume,
    effectivePan,
    REVERB_MAP[instrument] ?? 0.25
  );

  // Percussion drum kits (Acoustic, Tanggu, TR-808, Latin, TR-909, Jazz Brush, Lo-Fi, Taiko)
  if (
    instrument === 'drum_kit' ||
    instrument === 'tanggu' ||
    instrument === 'drum_808' ||
    instrument === 'latin_percussion' ||
    instrument === 'drum_edm_909' ||
    instrument === 'drum_jazz_brush' ||
    instrument === 'drum_lofi_vinyl' ||
    instrument === 'drum_orchestral_taiko' ||
    instrument === 'chinese_war_drums' ||
    instrument === 'drum_industrial_war'
  ) {
    triggerPercussionVoice(ctx, instrument, midi, t, vel, trackOut, getNoiseBuffer(ctx));
    return { stop: () => {} };
  }

  const stopCallbacks: ((releaseAt: number) => void)[] = [];

  const registerStop = (gainParam: AudioParam, nodes: AudioScheduledSourceNode[], releaseSec: number) => {
    stopCallbacks.push((releaseAt: number) => {
      const r = Math.max(ctx.currentTime, releaseAt);
      try {
        gainParam.cancelScheduledValues(r);
        gainParam.setTargetAtTime(0.0001, r, Math.max(0.015, releaseSec / 4));
      } catch {
        // ignore offline/finished
      }
      nodes.forEach((n) => {
        try {
          n.stop(r + releaseSec + 0.05);
        } catch {
          // ignore
        }
      });
    });
  };

  switch (instrument) {
    case 'grand_piano':
    case 'bright_pop_piano':
    case 'upright_piano':
    case 'honky_tonk_piano': {
      // Multi-partial acoustic piano family: Grand, Bright Pop, Vintage Upright & Honky-Tonk Tack
      const isBrightPop = instrument === 'bright_pop_piano';
      const isUpright = instrument === 'upright_piano';
      const isHonky = instrument === 'honky_tonk_piano';
      const release = isHonky ? 0.34 : isUpright ? 0.44 : 0.48;
      const tailEnd = t + Math.min(3.4, dur + release);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const peakCutoff = Math.min(
        isBrightPop ? 14200 : isHonky ? 11500 : isUpright ? 7200 : 11800,
        freq * (isBrightPop ? 4.8 + vel * 8.4 : isUpright ? 2.8 + vel * 4.8 : 3.6 + vel * 7.2)
      );
      filter.frequency.setValueAtTime(peakCutoff, t);
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(360, freq * (isBrightPop ? 2.45 : isUpright ? 1.65 : 2.05)),
        t + Math.min(1.8, dur + 0.45)
      );
      filter.Q.value = isHonky ? 1.1 : 0.7;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isHonky ? 0.46 : 0.54), t + (isUpright ? 0.009 : 0.005));
      env.gain.exponentialRampToValueAtTime(vel * 0.26, t + Math.min(0.48, dur * 0.7 + 0.14));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.16);

      let pianoOut: AudioNode = filter;
      if (isUpright || isHonky) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = isHonky ? 1480 : 285;
        body.Q.value = 1.5;
        body.gain.value = isHonky ? 4.2 : 3.6;
        filter.connect(body);
        pianoOut = body;
      }
      pianoOut.connect(env);
      env.connect(trackOut);

      const osc1 = ctx.createOscillator();
      osc1.type = isHonky ? 'sawtooth' : 'triangle';
      osc1.frequency.setValueAtTime(freq * (isHonky ? 0.992 : 1), t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq * (isHonky ? 1.0085 : isUpright ? 1.0022 : 1.0014), t);
      const g2 = ctx.createGain();
      g2.gain.value = isHonky ? 0.36 : isBrightPop ? 0.28 : 0.24;

      const osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * (isHonky ? 2.008 : 2.0022), t);
      const g3 = ctx.createGain();
      g3.gain.value = isBrightPop ? 0.28 : 0.22;

      const osc4 = ctx.createOscillator();
      osc4.type = 'sine';
      osc4.frequency.setValueAtTime(freq * 3.005, t);
      const g4 = ctx.createGain();
      g4.gain.setValueAtTime((isBrightPop ? 0.16 : isUpright ? 0.07 : 0.11) * vel, t);
      g4.gain.exponentialRampToValueAtTime(0.005, t + 0.35);

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      osc3.connect(g3);
      g3.connect(filter);
      osc4.connect(g4);
      g4.connect(filter);

      // Felt / Tack hammer noise thump
      const hammer = ctx.createBufferSource();
      hammer.buffer = getNoiseBuffer(ctx);
      const hBp = ctx.createBiquadFilter();
      hBp.type = 'bandpass';
      hBp.frequency.value = Math.min(5400, freq * (isHonky ? 5.2 : isBrightPop ? 4.4 : 3.5));
      hBp.Q.value = isHonky ? 2.0 : 1.4;
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(vel * (isHonky ? 0.2 : isBrightPop ? 0.16 : 0.14), t);
      hGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.022);
      hammer.connect(hBp);
      hBp.connect(hGain);
      hGain.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      osc3.start(t);
      osc4.start(t);
      hammer.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      osc3.stop(tailEnd);
      osc4.stop(tailEnd);
      hammer.stop(t + 0.03);
      registerStop(env.gain, [osc1, osc2, osc3, osc4], release);
      break;
    }

    case 'dx7_ep': {
      // Classic 80s DX7 Crystal FM Electric Piano: dual tine operators + stereo chorus shimmer
      const release = 0.42;
      const tailEnd = t + Math.min(3.0, dur + release);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + 0.004);
      env.gain.exponentialRampToValueAtTime(vel * 0.22, t + Math.min(0.85, dur * 0.7 + 0.18));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.14);
      env.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      [-4, 4].forEach((cents, idx) => {
        const car = ctx.createOscillator();
        car.type = 'sine';
        car.frequency.setValueAtTime(freq, t);
        car.detune.setValueAtTime(cents, t);

        const modBody = ctx.createOscillator();
        modBody.type = 'sine';
        modBody.frequency.setValueAtTime(freq, t);
        const mbG = ctx.createGain();
        mbG.gain.setValueAtTime(freq * (1.2 + vel * 1.1), t);
        mbG.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.12), t + 0.42);
        modBody.connect(mbG);
        mbG.connect(car.frequency);

        const modTine = ctx.createOscillator();
        modTine.type = 'sine';
        modTine.frequency.setValueAtTime(freq * 14, t);
        const mtG = ctx.createGain();
        mtG.gain.setValueAtTime(freq * (0.85 + vel * 1.4), t);
        mtG.gain.exponentialRampToValueAtTime(0.5, t + 0.09);
        modTine.connect(mtG);
        mtG.connect(car.frequency);

        const g = ctx.createGain();
        g.gain.value = idx === 0 ? 0.56 : 0.48;
        car.connect(g);
        g.connect(env);
        car.start(t);
        modBody.start(t);
        modTine.start(t);
        car.stop(tailEnd);
        modBody.stop(tailEnd);
        modTine.stop(tailEnd);
        nodes.push(car, modBody, modTine);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'felt_piano': {
      // Intimate damped felt piano: warm lowpass ceiling, mellow triangle+sine, soft felt thump
      const release = 0.56;
      const tailEnd = t + Math.min(3.5, dur + release);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(3400, freq * (2.2 + vel * 2.4)), t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(280, freq * 1.35), t + Math.min(1.2, dur + 0.35));
      filter.Q.value = 0.6;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.52, t + 0.015);
      env.gain.exponentialRampToValueAtTime(vel * 0.22, t + Math.min(0.65, dur * 0.75 + 0.15));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.2);

      filter.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 1.001, t);
      const o3 = ctx.createOscillator();
      o3.type = 'sine';
      o3.frequency.setValueAtTime(freq * 2.001, t);
      const g3 = ctx.createGain();
      g3.gain.value = 0.14;

      o1.connect(filter);
      o2.connect(filter);
      o3.connect(g3);
      g3.connect(filter);

      // Soft wool felt hammer thump
      const felt = ctx.createBufferSource();
      felt.buffer = getNoiseBuffer(ctx);
      const flp = ctx.createBiquadFilter();
      flp.type = 'lowpass';
      flp.frequency.value = 460;
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(vel * 0.16, t);
      fg.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
      felt.connect(flp);
      flp.connect(fg);
      fg.connect(trackOut);

      o1.start(t);
      o2.start(t);
      o3.start(t);
      felt.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      o3.stop(tailEnd);
      felt.stop(t + 0.04);
      registerStop(env.gain, [o1, o2, o3], release);
      break;
    }

    case 'electric_piano':
    case 'wurlitzer_ep':
    case 'lofi_keys': {
      const isWurli = instrument === 'wurlitzer_ep';
      const isLofi = instrument === 'lofi_keys';
      const release = isWurli ? 0.28 : isLofi ? 0.42 : 0.35;
      const tailEnd = t + Math.min(2.8, dur + release);

      const carrier = ctx.createOscillator();
      carrier.type = isLofi ? 'triangle' : 'sine';
      carrier.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * (isWurli ? 3 : isLofi ? 4 : 7), t);
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * (isWurli ? 1.85 : isLofi ? 0.65 : 1.45) * vel, t);
      modGain.gain.exponentialRampToValueAtTime(0.5, t + (isWurli ? 0.12 : 0.16));
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const warmth = ctx.createOscillator();
      warmth.type = 'triangle';
      warmth.frequency.setValueAtTime(freq * 2, t);
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime((isWurli ? 0.24 : isLofi ? 0.1 : 0.16) * vel, t);
      wGain.gain.exponentialRampToValueAtTime(0.01, t + 0.35);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isWurli ? 0.46 : 0.52), t + (isLofi ? 0.016 : 0.009));
      env.gain.exponentialRampToValueAtTime(vel * 0.26, t + Math.min(0.6, dur + 0.1));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.12);

      const nodesToStop: AudioScheduledSourceNode[] = [carrier, mod, warmth];

      if (isLofi) {
        // Subtle vintage tape wow/flutter pitch drift + warm tape filter
        const wow = ctx.createOscillator();
        wow.frequency.value = 0.85;
        const wowG = ctx.createGain();
        wowG.gain.value = 11;
        wow.connect(wowG);
        wowG.connect(carrier.detune);
        wowG.connect(warmth.detune);
        wow.start(t);
        wow.stop(tailEnd);
        nodesToStop.push(wow);

        const tapeLp = ctx.createBiquadFilter();
        tapeLp.type = 'lowpass';
        tapeLp.frequency.value = 2150;
        tapeLp.Q.value = 1.1;
        carrier.connect(env);
        warmth.connect(wGain);
        wGain.connect(env);
        env.connect(tapeLp);
        tapeLp.connect(trackOut);
      } else {
        const tremGain = ctx.createGain();
        tremGain.gain.value = isWurli ? 0.88 : 0.92;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = isWurli ? 5.6 : 4.2;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = isWurli ? 0.12 : 0.08;
        lfo.connect(lfoDepth);
        lfoDepth.connect(tremGain.gain);
        lfo.start(t);
        lfo.stop(tailEnd);
        nodesToStop.push(lfo);

        carrier.connect(env);
        warmth.connect(wGain);
        wGain.connect(env);
        if (isWurli) {
          const drive = ctx.createWaveShaper();
          drive.curve = getSoftDriveCurve(3.8);
          const mid = ctx.createBiquadFilter();
          mid.type = 'peaking';
          mid.frequency.value = 980;
          mid.gain.value = 4.2;
          env.connect(drive);
          drive.connect(mid);
          mid.connect(tremGain);
        } else {
          env.connect(tremGain);
        }
        tremGain.connect(trackOut);
      }

      carrier.start(t);
      mod.start(t);
      warmth.start(t);
      carrier.stop(tailEnd);
      mod.stop(tailEnd);
      warmth.stop(tailEnd);
      registerStop(env.gain, nodesToStop, release);
      break;
    }

    // ===== Physically Modeled Plucked & Struck Strings (Karplus-Strong Family) =====
    case 'acoustic_guitar':
    case 'fingerstyle_guitar':
    case 'twelve_string_guitar':
    case 'nylon_guitar':
    case 'electric_guitar':
    case 'chorus_electric_guitar':
    case 'crunch_guitar':
    case 'muted_guitar':
    case 'jazz_guitar':
    case 'overdrive_guitar':
    case 'metal_guitar':
    case 'ukulele':
    case 'banjo':
    case 'mandolin':
    case 'clavinet':
    case 'pizzicato_strings':
    case 'harp':
    case 'harpsichord':
    case 'guzheng':
    case 'guqin':
    case 'pipa':
    case 'zhongruan':
    case 'yangqin':
    case 'sitar':
    case 'koto':
    case 'shamisen':
    case 'oud': {
      const isGuzheng = instrument === 'guzheng';
      const isGuqin = instrument === 'guqin';
      const isPipa = instrument === 'pipa';
      const isZhongruan = instrument === 'zhongruan';
      const isYangqin = instrument === 'yangqin';
      const isSitar = instrument === 'sitar';
      const isKoto = instrument === 'koto';
      const isShamisen = instrument === 'shamisen';
      const isOud = instrument === 'oud';
      const isFingerstyle = instrument === 'fingerstyle_guitar';
      const isChorusElec = instrument === 'chorus_electric_guitar';
      const isCrunch = instrument === 'crunch_guitar';
      const isMutedGtr = instrument === 'muted_guitar';
      const isElectric = instrument === 'electric_guitar' || isChorusElec;
      const isJazzGtr = instrument === 'jazz_guitar';
      const isOverdrive = instrument === 'overdrive_guitar';
      const isMetal = instrument === 'metal_guitar';
      const isTwelve = instrument === 'twelve_string_guitar';
      const isNylon = instrument === 'nylon_guitar';
      const isUkulele = instrument === 'ukulele';
      const isBanjo = instrument === 'banjo';
      const isMandolin = instrument === 'mandolin';
      const isClavinet = instrument === 'clavinet';
      const isPizz = instrument === 'pizzicato_strings';
      const isHarp = instrument === 'harp';
      const isHarpsichord = instrument === 'harpsichord';

      const pluckDur = isMutedGtr
        ? Math.min(0.45, dur + 0.14)
        : isPipa || isUkulele || isBanjo || isPizz || isClavinet || isShamisen
          ? Math.min(1.2, dur + 0.42)
          : isGuzheng || isHarp || isGuqin || isSitar || isKoto
            ? Math.min(3.5, dur + 1.65)
            : isOverdrive || isMetal || isCrunch
              ? Math.min(3.3, dur + 1.3)
              : Math.min(2.5, dur + 0.9);

      const brightness = isHarpsichord
        ? 0.94
        : isYangqin || isSitar || isMandolin || isShamisen
          ? 0.91
          : isOverdrive || isMetal || isClavinet || isCrunch
            ? 0.89
            : isBanjo
              ? 0.88
              : isElectric || isTwelve
                ? 0.85
                : isGuzheng || isKoto
                  ? 0.82
                  : isPipa
                    ? 0.78
                    : isUkulele
                      ? 0.76
                      : isFingerstyle
                        ? 0.66
                        : isOud
                          ? 0.6
                          : isHarp
                            ? 0.62
                            : isZhongruan
                              ? 0.56
                              : isNylon
                                ? 0.52
                                : isMutedGtr
                                  ? 0.43
                                  : isGuqin || isJazzGtr || isPizz
                                    ? 0.45
                                    : 0.72;

      const decay = isMutedGtr
        ? 0.9858
        : isBanjo || isPizz
          ? 0.9885
          : isShamisen
            ? 0.9905
            : isPipa || isUkulele || isMandolin || isClavinet
              ? 0.9918
              : isHarpsichord
                ? 0.9942
                : isYangqin || isZhongruan || isOud
                  ? 0.9955
                  : isGuzheng || isHarp || isGuqin || isSitar || isKoto
                    ? 0.9974
                    : isOverdrive || isMetal
                      ? 0.9978
                      : isElectric || isTwelve || isCrunch || isFingerstyle
                        ? 0.9965
                        : isNylon || isJazzGtr
                          ? 0.995
                          : 0.9958;

      const pickPosition = isHarpsichord
        ? 0.09
        : isSitar
          ? 0.11
          : isYangqin
            ? 0.12
            : isPipa || isClavinet || isShamisen
              ? 0.14
              : isBanjo || isMandolin
                ? 0.16
                : isKoto
                  ? 0.18
                  : isGuzheng || isMutedGtr
                    ? 0.21
                    : isElectric || isOverdrive || isMetal || isCrunch
                      ? 0.24
                      : isUkulele || isTwelve
                        ? 0.28
                        : isZhongruan || isPizz || isOud || isFingerstyle
                          ? 0.34
                          : isGuqin || isNylon
                            ? 0.37
                            : isJazzGtr || isHarp
                              ? 0.43
                              : 0.3;

      const attackCrispness = isHarpsichord || isYangqin || isClavinet || isShamisen
        ? 0.95
        : isPipa || isBanjo || isMandolin
          ? 0.94
          : isOverdrive || isMetal || isSitar || isKoto || isCrunch || isMutedGtr
            ? 0.87
            : isGuzheng || isTwelve
              ? 0.86
              : isUkulele
                ? 0.72
                : isZhongruan || isOud || isFingerstyle
                  ? 0.6
                  : isNylon || isJazzGtr || isPizz
                    ? 0.44
                    : isGuqin
                      ? 0.42
                      : isHarp
                        ? 0.48
                        : 0.75;

      const buf = renderKarplusStrongBuffer(ctx, {
        freq,
        durationSec: pluckDur,
        sampleRate: ctx.sampleRate,
        brightness,
        decay,
        pickPosition,
        attackCrispness,
      });

      const src = ctx.createBufferSource();
      src.buffer = buf;
      const stopNodes: AudioScheduledSourceNode[] = [src];
      const stringBus = ctx.createGain();
      src.connect(stringBus);

      // Sympathetic double course for 12-string guitar, mandolin, pizzicato ensemble, chorus electric guitar
      if (isTwelve || isMandolin || isPizz || isChorusElec) {
        const pairFreq = isTwelve && midi < 60 ? freq * 2 : freq;
        const pairBuf =
          pairFreq === freq
            ? buf
            : renderKarplusStrongBuffer(ctx, {
                freq: pairFreq,
                durationSec: pluckDur,
                sampleRate: ctx.sampleRate,
                brightness: 0.88,
                decay: 0.996,
                pickPosition: 0.22,
                attackCrispness: 0.82,
              });
        const src2 = ctx.createBufferSource();
        src2.buffer = pairBuf;
        src2.detune.setValueAtTime(isTwelve ? 7 : isChorusElec ? 13 : isMandolin ? 5 : 9, t);
        if (isChorusElec) {
          const lfo = ctx.createOscillator();
          lfo.frequency.value = 1.9;
          const lfoG = ctx.createGain();
          lfoG.gain.value = 9;
          lfo.connect(lfoG);
          lfoG.connect(src2.detune);
          lfo.start(t);
          lfo.stop(t + pluckDur + 0.06);
          stopNodes.push(lfo);
        }
        const pGain = ctx.createGain();
        pGain.gain.value = isTwelve || isChorusElec ? 0.54 : 0.46;
        src2.connect(pGain);
        pGain.connect(stringBus);
        src2.start(t + (isChorusElec ? 0.012 : isTwelve ? 0.008 : 0.004));
        src2.stop(t + pluckDur + 0.06);
        stopNodes.push(src2);
      }

      // Guzheng gentle 吟揉 / Koto Oshide bend
      if ((isGuzheng || isKoto) && dur >= 0.4) {
        if (isKoto) {
          src.detune.setValueAtTime(24, t);
          src.detune.exponentialRampToValueAtTime(0.1, t + 0.095);
        }
        const vib = ctx.createOscillator();
        vib.frequency.value = isKoto ? 5.0 : 5.4;
        const vibGain = ctx.createGain();
        vibGain.gain.setValueAtTime(0, t);
        vibGain.gain.linearRampToValueAtTime(isKoto ? 12 : 14, t + 0.25);
        vib.connect(vibGain);
        vibGain.connect(src.detune);
        vib.start(t);
        vib.stop(t + pluckDur);
        stopNodes.push(vib);
      }

      // Guqin / Sitar / Oud expressive slide
      if (isGuqin || isSitar || isOud) {
        src.detune.setValueAtTime(isSitar ? -58 : isOud ? -22 : -32, t);
        src.detune.exponentialRampToValueAtTime(0.1, t + (isSitar ? 0.15 : isOud ? 0.07 : 0.11));
        if (dur >= 0.4) {
          const vib = ctx.createOscillator();
          vib.frequency.value = isSitar ? 4.6 : isOud ? 4.2 : 3.8;
          const vibGain = ctx.createGain();
          vibGain.gain.setValueAtTime(0, t + 0.14);
          vibGain.gain.linearRampToValueAtTime(isSitar ? 18 : 11, t + 0.45);
          vib.connect(vibGain);
          vibGain.connect(src.detune);
          vib.start(t);
          vib.stop(t + pluckDur);
          stopNodes.push(vib);
        }
      }

      let chain: AudioNode = stringBus;

      if (isMetal || isOverdrive || isCrunch) {
        const preGain = ctx.createGain();
        preGain.gain.value = isMetal ? 5.2 : isCrunch ? 2.1 : 3.6;
        const shaper = ctx.createWaveShaper();
        shaper.curve = getSoftDriveCurve(isMetal ? 42 : isCrunch ? 11 : 26);
        shaper.oversample = '2x';
        const bodyPeak = ctx.createBiquadFilter();
        bodyPeak.type = 'peaking';
        bodyPeak.frequency.value = isMetal ? 165 : 240;
        bodyPeak.Q.value = 1.2;
        bodyPeak.gain.value = isMetal ? 4.2 : 3.5;

        const midEq = ctx.createBiquadFilter();
        midEq.type = 'peaking';
        midEq.frequency.value = isMetal ? 760 : isCrunch ? 1150 : 1850;
        midEq.Q.value = isMetal ? 1.4 : 1.6;
        midEq.gain.value = isMetal ? -6.5 : isCrunch ? 4.5 : 5.5;

        const cabLp = ctx.createBiquadFilter();
        cabLp.type = 'lowpass';
        cabLp.frequency.value = isMetal ? 3900 : isCrunch ? 3600 : 3250;
        cabLp.Q.value = 1.1;

        chain.connect(preGain);
        preGain.connect(shaper);
        shaper.connect(bodyPeak);
        bodyPeak.connect(midEq);
        if (isMetal) {
          const bite = ctx.createBiquadFilter();
          bite.type = 'peaking';
          bite.frequency.value = 2650;
          bite.Q.value = 1.6;
          bite.gain.value = 6.0;
          midEq.connect(bite);
          bite.connect(cabLp);
        } else {
          midEq.connect(cabLp);
        }
        chain = cabLp;
      } else if (isSitar || isShamisen) {
        // Jawari / Sawari nonlinear buzz + resonant skin/bridge formants
        const jawari = ctx.createWaveShaper();
        jawari.curve = getSoftDriveCurve(isShamisen ? 3.2 : 5.5);
        const f1 = ctx.createBiquadFilter();
        f1.type = 'peaking';
        f1.frequency.value = isShamisen ? 1350 : 1750;
        f1.Q.value = 2.6;
        f1.gain.value = 7.0;
        const f2 = ctx.createBiquadFilter();
        f2.type = 'peaking';
        f2.frequency.value = isShamisen ? 2850 : 3400;
        f2.Q.value = 2.2;
        f2.gain.value = isShamisen ? 4.5 : 6.0;
        chain.connect(jawari);
        jawari.connect(f1);
        f1.connect(f2);
        chain = f2;
        if (isShamisen) {
          const bachi = ctx.createBufferSource();
          bachi.buffer = getNoiseBuffer(ctx);
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 1850;
          bp.Q.value = 1.8;
          const bg = ctx.createGain();
          bg.gain.setValueAtTime(vel * 0.28, t);
          bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
          bachi.connect(bp);
          bp.connect(bg);
          bg.connect(trackOut);
          bachi.start(t);
          bachi.stop(t + 0.022);
        }
      } else if (isElectric || isJazzGtr) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = getSoftDriveCurve(isJazzGtr ? 2.5 : isChorusElec ? 4.0 : 6);
        const cab = ctx.createBiquadFilter();
        cab.type = 'lowpass';
        cab.frequency.value = isJazzGtr ? 2100 : isChorusElec ? 4800 : 3800;
        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = isJazzGtr ? 320 : isChorusElec ? 2200 : 1150;
        mid.gain.value = isJazzGtr ? 5.0 : 4.2;
        chain.connect(shaper);
        shaper.connect(mid);
        mid.connect(cab);
        chain = cab;
      } else if (isMutedGtr) {
        const palm = ctx.createBiquadFilter();
        palm.type = 'peaking';
        palm.frequency.value = 280;
        palm.Q.value = 1.6;
        palm.gain.value = 4.5;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1950;
        chain.connect(palm);
        palm.connect(lp);
        chain = lp;
      } else if (isBanjo || isClavinet) {
        const head = ctx.createBiquadFilter();
        head.type = 'peaking';
        head.frequency.value = isBanjo ? 1280 : 1950;
        head.Q.value = 2.4;
        head.gain.value = isBanjo ? 7.5 : 6.0;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = isBanjo ? 220 : 120;
        chain.connect(hp);
        hp.connect(head);
        chain = head;
      } else if (isPipa) {
        const f1 = ctx.createBiquadFilter();
        f1.type = 'peaking';
        f1.frequency.value = 1480;
        f1.Q.value = 2.4;
        f1.gain.value = 6.5;
        const f2 = ctx.createBiquadFilter();
        f2.type = 'peaking';
        f2.frequency.value = 2750;
        f2.Q.value = 2.0;
        f2.gain.value = 4.0;
        chain.connect(f1);
        f1.connect(f2);
        chain = f2;

        const snap = ctx.createBufferSource();
        snap.buffer = getNoiseBuffer(ctx);
        const sBp = ctx.createBiquadFilter();
        sBp.type = 'bandpass';
        sBp.frequency.value = 3200;
        sBp.Q.value = 2.2;
        const sGain = ctx.createGain();
        sGain.gain.setValueAtTime(vel * 0.26, t);
        sGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
        snap.connect(sBp);
        sBp.connect(sGain);
        sGain.connect(trackOut);
        snap.start(t);
        snap.stop(t + 0.02);
      } else if (isYangqin || isMandolin) {
        const res = ctx.createBiquadFilter();
        res.type = 'peaking';
        res.frequency.value = isMandolin ? 2500 : 2200;
        res.Q.value = 2.0;
        res.gain.value = 5.5;
        const air = ctx.createBiquadFilter();
        air.type = 'highshelf';
        air.frequency.value = 3600;
        air.gain.value = 4.5;
        chain.connect(res);
        res.connect(air);
        chain = air;
      } else if (isGuzheng || isKoto) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = isKoto ? 680 : 820;
        body.Q.value = 1.6;
        body.gain.value = isKoto ? 5.0 : 4.0;
        const shine = ctx.createBiquadFilter();
        shine.type = 'highshelf';
        shine.frequency.value = 3000;
        shine.gain.value = isKoto ? 2.5 : 3.5;
        chain.connect(body);
        body.connect(shine);
        chain = shine;
      } else if (isGuqin || isZhongruan || isOud) {
        const chamber = ctx.createBiquadFilter();
        chamber.type = 'peaking';
        chamber.frequency.value = isZhongruan ? 240 : isOud ? 290 : 310;
        chamber.Q.value = 2.1;
        chamber.gain.value = isOud ? 6.5 : 6.0;
        const warmLp = ctx.createBiquadFilter();
        warmLp.type = 'lowpass';
        warmLp.frequency.value = isOud ? 3100 : isZhongruan ? 2900 : 2600;
        chain.connect(chamber);
        chamber.connect(warmLp);
        chain = warmLp;
      } else if (isHarpsichord) {
        const quill = ctx.createBiquadFilter();
        quill.type = 'highshelf';
        quill.frequency.value = 2200;
        quill.gain.value = 7.0;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 140;
        chain.connect(hp);
        hp.connect(quill);
        chain = quill;
      } else if (isUkulele) {
        const smallBody = ctx.createBiquadFilter();
        smallBody.type = 'peaking';
        smallBody.frequency.value = 540;
        smallBody.Q.value = 2.0;
        smallBody.gain.value = 5.2;
        const sparkle = ctx.createBiquadFilter();
        sparkle.type = 'peaking';
        sparkle.frequency.value = 1650;
        sparkle.Q.value = 1.4;
        sparkle.gain.value = 3.0;
        chain.connect(smallBody);
        smallBody.connect(sparkle);
        chain = sparkle;
      } else if (isNylon || isPizz) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = isPizz ? 250 : 195;
        body.Q.value = 1.6;
        body.gain.value = 5.2;
        const softLp = ctx.createBiquadFilter();
        softLp.type = 'lowpass';
        softLp.frequency.value = isPizz ? 2400 : 3100;
        chain.connect(body);
        body.connect(softLp);
        chain = softLp;
      } else if (instrument === 'acoustic_guitar' || isTwelve || isFingerstyle) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = isFingerstyle ? 185 : 210;
        body.Q.value = 1.5;
        body.gain.value = isFingerstyle ? 4.8 : 4.2;
        if (isFingerstyle) {
          const warmLp = ctx.createBiquadFilter();
          warmLp.type = 'lowpass';
          warmLp.frequency.value = 4400;
          chain.connect(body);
          body.connect(warmLp);
          chain = warmLp;
        } else {
          chain.connect(body);
          chain = body;
        }
      }

      const env = ctx.createGain();
      const gainScale = isMetal
        ? 0.24
        : isOverdrive
          ? 0.28
          : isCrunch
            ? 0.34
            : isElectric || isSitar || isShamisen
              ? 0.42
              : isHarpsichord || isTwelve
                ? 0.48
                : isPipa || isYangqin || isBanjo || isClavinet || isMutedGtr
                  ? 0.56
                  : 0.66;
      env.gain.setValueAtTime(vel * gainScale, t);
      const releaseStart = t + Math.max(dur, isMutedGtr ? 0.08 : isPipa || isUkulele || isBanjo || isPizz || isClavinet || isShamisen ? 0.16 : 0.45);
      env.gain.setTargetAtTime(
        0.0001,
        releaseStart,
        isHarp || isGuzheng || isGuqin || isSitar || isKoto ? 0.36 : isMutedGtr ? 0.05 : isPizz || isClavinet ? 0.08 : 0.18
      );

      chain.connect(env);
      env.connect(trackOut);

      src.start(t);
      src.stop(t + pluckDur + 0.05);
      registerStop(env.gain, stopNodes, isHarp || isGuzheng || isGuqin || isSitar || isKoto ? 0.45 : isMutedGtr ? 0.08 : 0.18);
      break;
    }

    case 'electric_bass':
    case 'pick_bass':
    case 'fretless_bass':
    case 'slap_bass':
    case 'upright_bass': {
      const isUpright = instrument === 'upright_bass';
      const isSlap = instrument === 'slap_bass';
      const isPick = instrument === 'pick_bass';
      const isFretless = instrument === 'fretless_bass';
      const release = isUpright || isFretless ? 0.24 : 0.16;
      const tailEnd = t + dur + release + 0.1;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      const over = ctx.createOscillator();
      over.type = isUpright || isFretless ? 'triangle' : 'sawtooth';
      if (isFretless) {
        sub.frequency.setValueAtTime(freq * 0.968, t);
        sub.frequency.exponentialRampToValueAtTime(freq, t + 0.048);
        over.frequency.setValueAtTime(freq * 0.968, t);
        over.frequency.exponentialRampToValueAtTime(freq, t + 0.048);
      } else {
        sub.frequency.setValueAtTime(freq, t);
        over.frequency.setValueAtTime(freq, t);
      }
      const overGain = ctx.createGain();
      overGain.gain.value = isSlap ? 0.68 : isPick ? 0.58 : isUpright || isFretless ? 0.48 : 0.42;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(
        Math.min(
          isSlap ? 5400 : isPick ? 3600 : isUpright || isFretless ? 1750 : 2600,
          freq * (isSlap ? 12 + vel * 12 : isPick ? 8 + vel * 8 : isUpright ? 3.5 + vel * 3.5 : 4.5 + vel * 5)
        ),
        t
      );
      lp.frequency.exponentialRampToValueAtTime(
        Math.max(150, freq * (isSlap ? 2.6 : isPick ? 2.9 : isUpright ? 1.8 : 2.2)),
        t + (isSlap || isPick ? 0.08 : isUpright ? 0.18 : 0.14)
      );
      lp.Q.value = isSlap ? 3.2 : isPick ? 2.2 : isUpright || isFretless ? 1.8 : 1.4;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(
        vel * (isUpright ? 0.78 : isSlap ? 0.76 : isFretless ? 0.72 : 0.72),
        t + (isUpright || isFretless ? 0.018 : isPick ? 0.004 : 0.005)
      );
      env.gain.exponentialRampToValueAtTime(vel * (isUpright ? 0.28 : isSlap ? 0.36 : 0.46), t + Math.min(0.45, dur + 0.08));
      env.gain.setTargetAtTime(0.0001, t + dur, isUpright || isFretless ? 0.09 : 0.06);

      sub.connect(lp);
      over.connect(overGain);
      overGain.connect(lp);

      const bassNodes: AudioScheduledSourceNode[] = [sub, over];

      if (isSlap || isPick) {
        // Metallic fret-slap or hard pick transient
        const fret = ctx.createBufferSource();
        fret.buffer = getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = isSlap ? 3400 : 2800;
        bp.Q.value = 2.0;
        const fg = ctx.createGain();
        fg.gain.setValueAtTime(vel * (isSlap ? 0.34 : 0.22), t);
        fg.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
        fret.connect(bp);
        bp.connect(fg);
        fg.connect(trackOut);
        fret.start(t);
        fret.stop(t + 0.025);
        if (isPick) {
          const drive = ctx.createWaveShaper();
          drive.curve = getSoftDriveCurve(3.2);
          lp.connect(drive);
          drive.connect(env);
        } else {
          lp.connect(env);
        }
      } else if (isFretless) {
        const sing = ctx.createBiquadFilter();
        sing.type = 'peaking';
        sing.frequency.value = 680;
        sing.Q.value = 2.0;
        sing.gain.value = 5.0;
        lp.connect(sing);
        sing.connect(env);

        const vib = ctx.createOscillator();
        vib.frequency.value = 4.8;
        const vg = ctx.createGain();
        vg.gain.setValueAtTime(0, t + 0.12);
        vg.gain.linearRampToValueAtTime(12, t + 0.36);
        vib.connect(vg);
        vg.connect(sub.detune);
        vg.connect(over.detune);
        vib.start(t);
        vib.stop(tailEnd);
        bassNodes.push(vib);
      } else if (isUpright) {
        const wood = ctx.createBiquadFilter();
        wood.type = 'peaking';
        wood.frequency.value = 145;
        wood.Q.value = 1.6;
        wood.gain.value = 5.0;
        lp.connect(wood);
        wood.connect(env);

        const thump = ctx.createBufferSource();
        thump.buffer = getNoiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 460;
        bp.Q.value = 1.5;
        const tg = ctx.createGain();
        tg.gain.setValueAtTime(vel * 0.22, t);
        tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
        thump.connect(bp);
        bp.connect(tg);
        tg.connect(trackOut);
        thump.start(t);
        thump.stop(t + 0.035);
      } else {
        lp.connect(env);
      }

      env.connect(trackOut);
      sub.start(t);
      over.start(t);
      sub.stop(tailEnd);
      over.stop(tailEnd);
      registerStop(env.gain, bassNodes, release);
      break;
    }

    case 'bass_808_glide': {
      // Trap / Hip-Hop 808 Glide Sub Bass
      const release = 0.34;
      const tailEnd = t + dur + release + 0.14;
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq * 1.42, t);
      sub.frequency.exponentialRampToValueAtTime(freq, t + 0.036);

      const satOsc = ctx.createOscillator();
      satOsc.type = 'triangle';
      satOsc.frequency.setValueAtTime(freq * 1.42, t);
      satOsc.frequency.exponentialRampToValueAtTime(freq, t + 0.036);
      const sg = ctx.createGain();
      sg.gain.value = 0.26;

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(4.2);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.56, t + 0.006);
      env.gain.exponentialRampToValueAtTime(vel * 0.34, t + Math.min(0.45, dur + 0.08));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      sub.connect(drive);
      satOsc.connect(sg);
      sg.connect(drive);
      drive.connect(lp);
      lp.connect(env);
      env.connect(trackOut);
      sub.start(t);
      satOsc.start(t);
      sub.stop(tailEnd);
      satOsc.stop(tailEnd);
      registerStop(env.gain, [sub, satOsc], release);
      break;
    }

    case 'synth_moog_bass': {
      // Fat 3-oscillator Minimoog ladder bass
      const release = 0.16;
      const tailEnd = t + dur + release + 0.1;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.6;
      lp.frequency.setValueAtTime(Math.min(4200, freq * (5 + vel * 6)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 1.65), t + Math.min(0.18, dur * 0.7 + 0.05));

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(4.5);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + 0.007);
      env.gain.exponentialRampToValueAtTime(vel * 0.28, t + Math.min(0.35, dur + 0.05));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(drive);
      drive.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(freq, t);
      o2.detune.setValueAtTime(8, t);
      const sub = ctx.createOscillator();
      sub.type = 'square';
      sub.frequency.setValueAtTime(freq * 0.5, t);
      const sg = ctx.createGain();
      sg.gain.value = 0.36;

      o1.connect(lp);
      o2.connect(lp);
      sub.connect(sg);
      sg.connect(lp);
      o1.start(t);
      o2.start(t);
      sub.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      sub.stop(tailEnd);
      registerStop(env.gain, [o1, o2, sub], release);
      break;
    }

    case 'violin':
    case 'viola':
    case 'cello':
    case 'contrabass':
    case 'erhu':
    case 'matouqin': {
      const isViola = instrument === 'viola';
      const isCello = instrument === 'cello';
      const isContra = instrument === 'contrabass';
      const isErhu = instrument === 'erhu';
      const isMatouqin = instrument === 'matouqin';
      const attack = isErhu ? 0.085 : isContra ? 0.14 : isMatouqin ? 0.13 : isCello || isViola ? 0.11 : 0.095;
      const release = isCello || isMatouqin || isContra ? 0.3 : 0.24;
      const tailEnd = t + dur + release + 0.16;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = isErhu || isMatouqin || isContra ? 'triangle' : 'sawtooth';

      if (isErhu) {
        osc1.frequency.setValueAtTime(freq * 0.968, t);
        osc1.frequency.exponentialRampToValueAtTime(freq, t + 0.085);
        osc2.frequency.setValueAtTime(freq * 1.936, t);
        osc2.frequency.exponentialRampToValueAtTime(freq * 2, t + 0.085);
      } else if (isMatouqin) {
        osc1.frequency.setValueAtTime(freq * 0.955, t);
        osc1.frequency.exponentialRampToValueAtTime(freq, t + 0.11);
        osc2.frequency.setValueAtTime(freq * 0.955, t);
        osc2.frequency.exponentialRampToValueAtTime(freq * 0.997, t + 0.11);
      } else {
        osc1.frequency.setValueAtTime(freq, t);
        osc2.frequency.setValueAtTime(freq * (isContra ? 0.998 : isCello ? 0.9985 : isViola ? 0.999 : 1.0022), t);
      }

      const vib = ctx.createOscillator();
      vib.frequency.value = isErhu ? 5.8 : isMatouqin ? 5.0 : isContra ? 4.2 : isCello ? 4.7 : isViola ? 5.1 : 5.5;
      const vibDepth = ctx.createGain();
      vibDepth.gain.setValueAtTime(0, t);
      vibDepth.gain.linearRampToValueAtTime(
        isMatouqin ? 30 : isErhu ? 26 : isContra ? 8 : isCello ? 12 : isViola ? 14 : 16,
        t + Math.min(0.32, dur * 0.5 + 0.12)
      );
      vib.connect(vibDepth);
      vibDepth.connect(osc1.detune);
      vibDepth.connect(osc2.detune);

      const mix = ctx.createGain();
      const g2 = ctx.createGain();
      g2.gain.value = isErhu ? 0.34 : isContra ? 0.58 : isMatouqin ? 0.52 : 0.45;
      osc1.connect(mix);
      osc2.connect(g2);
      g2.connect(mix);

      const extraNodes: AudioScheduledSourceNode[] = [osc1, osc2, vib];
      if (isContra) {
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(freq, t);
        const sg = ctx.createGain();
        sg.gain.value = 0.42;
        sub.connect(sg);
        sg.connect(mix);
        sub.start(t);
        sub.stop(tailEnd);
        extraNodes.push(sub);
      }

      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = isErhu ? 1280 : isContra ? 135 : isMatouqin ? 360 : isCello ? 210 : isViola ? 320 : 440;
      f1.Q.value = isErhu ? 3.2 : isMatouqin ? 2.4 : 1.5;
      f1.gain.value = isErhu ? 10 : isMatouqin ? 8 : isContra || isViola ? 6 : 5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = isErhu ? 3100 : isContra ? 1250 : isMatouqin ? 2150 : isCello ? 1900 : isViola ? 2950 : 4200;
      f2.Q.value = isErhu ? 1.8 : 0.9;

      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      const bowBp = ctx.createBiquadFilter();
      bowBp.type = 'bandpass';
      bowBp.frequency.value = isContra ? 650 : isCello || isMatouqin ? 1100 : isViola ? 1850 : 2800;
      bowBp.Q.value = 1.8;
      const bowGain = ctx.createGain();
      bowGain.gain.value = isMatouqin ? 0.065 : 0.045;
      bow.connect(bowBp);
      bowBp.connect(bowGain);
      bowGain.connect(f2);
      extraNodes.push(bow);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isErhu || isMatouqin ? 0.38 : isContra ? 0.42 : 0.34), t + Math.min(attack, dur * 0.5));
      env.gain.setValueAtTime(vel * (isErhu || isMatouqin ? 0.35 : isContra ? 0.38 : 0.32), t + Math.max(0.02, dur - 0.03));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(f1);
      f1.connect(f2);
      f2.connect(env);
      env.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      vib.start(t);
      bow.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      vib.stop(tailEnd);
      bow.stop(tailEnd);
      registerStop(env.gain, extraNodes, release);
      break;
    }

    case 'string_ensemble':
    case 'chamber_strings': {
      // Realistic symphonic scoring-stage string ensemble: warm bowed PeriodicWave + async per-voice vibrato
      const isChamber = instrument === 'chamber_strings';
      const attack = isChamber ? Math.min(0.18, dur * 0.35 + 0.04) : Math.min(0.36, dur * 0.48 + 0.08);
      const release = isChamber ? 0.45 : 0.72;
      const tailEnd = t + dur + release + 0.25;

      const bodyLow = ctx.createBiquadFilter();
      bodyLow.type = 'peaking';
      bodyLow.frequency.value = isChamber ? 380 : 240;
      bodyLow.Q.value = 1.1;
      bodyLow.gain.value = 4.6;

      const bodyMid = ctx.createBiquadFilter();
      bodyMid.type = 'peaking';
      bodyMid.frequency.value = isChamber ? 1150 : 620;
      bodyMid.Q.value = 1.3;
      bodyMid.gain.value = 2.6;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.65;
      const startCut = Math.max(360, freq * 1.9);
      const swellCut = Math.min(isChamber ? 4200 : 3200, freq * (4.2 + vel * 2.2) + 720);
      lp.frequency.setValueAtTime(startCut, t);
      lp.frequency.exponentialRampToValueAtTime(swellCut, t + Math.min(attack * 1.1, dur * 0.6));

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isChamber ? 0.3 : 0.28), t + attack);
      env.gain.setTargetAtTime(vel * (isChamber ? 0.26 : 0.25), t + attack, 0.4);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);

      bodyLow.connect(bodyMid);
      bodyMid.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      const wave = getWarmStringsWave(ctx);
      const voiceSpecs: [number, number, number][] = isChamber
        ? [[-5, 4.9, 9], [0, 5.4, 11], [6, 4.4, 8]]
        : [[-11, 4.1, 10], [-4, 4.8, 12], [0, 5.3, 11], [5, 4.5, 12], [12, 5.7, 9]];
      const nodes: AudioScheduledSourceNode[] = [];
      voiceSpecs.forEach(([cents, vibHz, vibDepth]) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(wave);
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);

        const vib = ctx.createOscillator();
        vib.frequency.value = vibHz;
        const vg = ctx.createGain();
        vg.gain.setValueAtTime(0, t);
        vg.gain.linearRampToValueAtTime(vibDepth, t + Math.min(0.42, dur * 0.55 + 0.12));
        vib.connect(vg);
        vg.connect(o.detune);

        o.connect(bodyLow);
        o.start(t);
        vib.start(t);
        o.stop(tailEnd);
        vib.stop(tailEnd);
        nodes.push(o, vib);
      });

      // Soft rosin bow air layer for acoustic realism
      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      bow.loop = true;
      const bbp = ctx.createBiquadFilter();
      bbp.type = 'bandpass';
      bbp.frequency.value = isChamber ? 2400 : 1850;
      bbp.Q.value = 1.4;
      const bg = ctx.createGain();
      bg.gain.value = 0.022;
      bow.connect(bbp);
      bbp.connect(bg);
      bg.connect(env);
      bow.start(t);
      bow.stop(tailEnd);
      nodes.push(bow);

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'staccato_strings': {
      // Crisp spiccato/staccato orchestral bow burst
      const release = 0.14;
      const hitDur = Math.min(0.42, dur + 0.08);
      const tailEnd = t + hitDur + release + 0.08;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.3;
      lp.frequency.setValueAtTime(Math.min(7200, freq * 6.5 + 800), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(450, freq * 2.1), t + 0.11);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.36, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.002, t + hitDur);
      env.gain.setTargetAtTime(0.0001, t + hitDur, 0.04);

      lp.connect(env);
      env.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      [-5, 6].forEach((d) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      const rosin = ctx.createBufferSource();
      rosin.buffer = getNoiseBuffer(ctx);
      const rbp = ctx.createBiquadFilter();
      rbp.type = 'bandpass';
      rbp.frequency.value = 2600;
      rbp.Q.value = 1.6;
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(vel * 0.14, t);
      rg.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      rosin.connect(rbp);
      rbp.connect(rg);
      rg.connect(env);
      rosin.start(t);
      rosin.stop(t + 0.055);
      nodes.push(rosin);
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'flute':
    case 'piccolo':
    case 'irish_whistle':
    case 'dizi':
    case 'xiao':
    case 'shakuhachi':
    case 'pan_flute':
    case 'ocarina':
    case 'hulusi':
    case 'bawu':
    case 'clarinet': {
      const isPiccolo = instrument === 'piccolo';
      const isWhistle = instrument === 'irish_whistle';
      const isDizi = instrument === 'dizi';
      const isXiao = instrument === 'xiao';
      const isShaku = instrument === 'shakuhachi';
      const isPan = instrument === 'pan_flute';
      const isOcarina = instrument === 'ocarina';
      const isHulusi = instrument === 'hulusi';
      const isBawu = instrument === 'bawu';
      const isClarinet = instrument === 'clarinet';
      const attack = isXiao || isPan ? 0.11 : isShaku ? 0.08 : isWhistle || isPiccolo ? 0.042 : isClarinet || isBawu ? 0.05 : 0.065;
      const release = isXiao || isPan || isShaku ? 0.26 : 0.18;
      const tailEnd = t + dur + release + 0.14;

      const osc = ctx.createOscillator();
      if (isClarinet || isHulusi || isBawu) {
        osc.setPeriodicWave(getClarinetWave(ctx));
      } else {
        osc.type = 'sine';
      }

      if (isShaku || isHulusi) {
        osc.frequency.setValueAtTime(freq * (isShaku ? 0.96 : 0.978), t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + (isShaku ? 0.085 : 0.065));
      } else if (isWhistle) {
        osc.frequency.setValueAtTime(freq * 1.045, t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + 0.028);
      } else {
        osc.frequency.setValueAtTime(freq, t);
      }

      const nodesToStop: AudioScheduledSourceNode[] = [osc];
      const mix = ctx.createGain();
      osc.connect(mix);

      if (!isClarinet && !isHulusi && !isBawu) {
        const h2 = ctx.createOscillator();
        h2.type = 'sine';
        h2.frequency.setValueAtTime(freq * (isXiao || isPan ? 3 : 2), t);
        const h2g = ctx.createGain();
        h2g.gain.value = isDizi ? 0.28 : isPiccolo ? 0.26 : isWhistle ? 0.22 : isOcarina ? 0.06 : isXiao || isPan ? 0.12 : 0.18;
        h2.connect(h2g);
        h2g.connect(mix);
        h2.start(t);
        h2.stop(tailEnd);
        nodesToStop.push(h2);
      }

      if (isDizi) {
        const dimo = ctx.createOscillator();
        dimo.type = 'sawtooth';
        dimo.frequency.setValueAtTime(freq, t);
        const dimoBp = ctx.createBiquadFilter();
        dimoBp.type = 'bandpass';
        dimoBp.frequency.value = Math.min(5500, Math.max(2400, freq * 3.5));
        dimoBp.Q.value = 3.5;
        const dimoGain = ctx.createGain();
        dimoGain.gain.value = 0.22;
        dimo.connect(dimoBp);
        dimoBp.connect(dimoGain);
        dimoGain.connect(mix);
        dimo.start(t);
        dimo.stop(tailEnd);
        nodesToStop.push(dimo);
      }

      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      const bBp = ctx.createBiquadFilter();
      bBp.type = 'bandpass';
      bBp.frequency.value = Math.min(6800, freq * (isShaku ? 2.8 : isPan ? 3.1 : isXiao ? 2.2 : isPiccolo || isWhistle ? 2.4 : isClarinet ? 1.8 : 2.6));
      bBp.Q.value = isShaku || isPan ? 1.3 : isXiao ? 1.5 : 2.0;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(
        vel * (isShaku ? 0.42 : isPan ? 0.34 : isXiao ? 0.26 : isWhistle ? 0.22 : isOcarina || isHulusi || isBawu || isClarinet ? 0.05 : 0.16),
        t
      );
      bGain.gain.exponentialRampToValueAtTime(
        vel * (isShaku || isPan ? 0.1 : isXiao ? 0.085 : isWhistle ? 0.045 : 0.025),
        t + (isShaku || isPan || isXiao ? 0.17 : 0.09)
      );
      breath.connect(bBp);
      bBp.connect(bGain);
      bGain.connect(mix);
      breath.start(t);
      breath.stop(tailEnd);
      nodesToStop.push(breath);

      const vib = ctx.createOscillator();
      vib.frequency.value = isDizi ? 5.6 : isWhistle || isPiccolo ? 5.8 : isHulusi ? 5.4 : isXiao || isShaku ? 4.3 : 5.0;
      const vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(0, t);
      vibGain.gain.linearRampToValueAtTime(
        isClarinet ? 7 : isHulusi ? 20 : isXiao || isShaku ? 16 : isOcarina ? 9 : isPiccolo ? 11 : 14,
        t + 0.25
      );
      vib.connect(vibGain);
      vibGain.connect(osc.detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodesToStop.push(vib);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isBawu
        ? 1850
        : isHulusi
          ? 2100
          : isOcarina
            ? 2300
            : isClarinet
              ? 2600
              : isXiao
                ? 2400
                : isShaku || isPan
                  ? 3800
                  : isPiccolo
                    ? 7800
                    : isDizi || isWhistle
                      ? 6500
                      : 4800;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isClarinet || isBawu || isHulusi ? 0.42 : isPiccolo ? 0.36 : 0.46), t + Math.min(attack, dur * 0.45));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc.start(t);
      osc.stop(tailEnd);
      registerStop(env.gain, nodesToStop, release);
      break;
    }

    case 'oboe':
    case 'english_horn':
    case 'bassoon':
    case 'soprano_sax':
    case 'alto_sax':
    case 'tenor_sax':
    case 'harmonica':
    case 'suona':
    case 'sheng':
    case 'bagpipes': {
      const isEnglishHorn = instrument === 'english_horn';
      const isSopranoSax = instrument === 'soprano_sax';
      const isAltoSax = instrument === 'alto_sax';
      const isTenorSax = instrument === 'tenor_sax';
      const isSax = isSopranoSax || isAltoSax || isTenorSax;
      const isBassoon = instrument === 'bassoon';
      const isHarmonica = instrument === 'harmonica';
      const isSuona = instrument === 'suona';
      const isSheng = instrument === 'sheng';
      const isBagpipes = instrument === 'bagpipes';
      const attack = isSheng ? 0.045 : isSuona || isHarmonica || isBagpipes ? 0.035 : isSax ? 0.065 : 0.055;
      const release = isSheng ? 0.2 : 0.18;
      const tailEnd = t + dur + release + 0.12;

      const osc = ctx.createOscillator();
      osc.setPeriodicWave(
        isSax ? getSaxWave(ctx) : isSheng ? getShengWave(ctx) : getOboeWave(ctx)
      );

      if (isSax || isSuona || isHarmonica) {
        osc.frequency.setValueAtTime(
          freq * (isSuona ? 0.945 : isHarmonica ? 0.978 : isTenorSax ? 0.968 : isSopranoSax ? 0.98 : 0.974),
          t
        );
        osc.frequency.exponentialRampToValueAtTime(freq, t + (isSuona ? 0.055 : 0.075));
      } else if (isBagpipes) {
        // Scottish grace-note flick into chanter pitch
        osc.frequency.setValueAtTime(freq * 0.94, t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + 0.025);
      } else {
        osc.frequency.setValueAtTime(freq, t);
      }

      const nodesToStop: AudioScheduledSourceNode[] = [osc];
      const mix = ctx.createGain();
      osc.connect(mix);

      if (isSuona || isHarmonica || isBagpipes) {
        const bite = ctx.createOscillator();
        bite.type = 'sawtooth';
        bite.frequency.setValueAtTime(freq * (isSuona || isBagpipes ? 0.945 : 0.978), t);
        bite.frequency.exponentialRampToValueAtTime(freq, t + (isBagpipes ? 0.025 : 0.055));
        const bg = ctx.createGain();
        bg.gain.value = isSuona ? 0.55 : isBagpipes ? 0.42 : 0.34;
        bite.connect(bg);
        bg.connect(mix);
        bite.start(t);
        bite.stop(tailEnd);
        nodesToStop.push(bite);
      } else if (isSheng) {
        const twin = ctx.createOscillator();
        twin.setPeriodicWave(getShengWave(ctx));
        twin.frequency.setValueAtTime(freq, t);
        twin.detune.setValueAtTime(3.5, t);
        const tg = ctx.createGain();
        tg.gain.value = 0.4;
        twin.connect(tg);
        tg.connect(mix);
        twin.start(t);
        twin.stop(tailEnd);
        nodesToStop.push(twin);
      }

      if (isBagpipes) {
        // Authentic Scottish Highland fifth + octave drone bed
        [0.5, 0.75].forEach((ratio) => {
          const drone = ctx.createOscillator();
          drone.type = 'sawtooth';
          drone.frequency.setValueAtTime(freq * ratio, t);
          const dlp = ctx.createBiquadFilter();
          dlp.type = 'lowpass';
          dlp.frequency.value = 1100;
          const dg = ctx.createGain();
          dg.gain.value = 0.14;
          drone.connect(dlp);
          dlp.connect(dg);
          dg.connect(mix);
          drone.start(t);
          drone.stop(tailEnd);
          nodesToStop.push(drone);
        });
      }

      if (isTenorSax || isHarmonica) {
        // Subtle smoky air breath
        const air = ctx.createBufferSource();
        air.buffer = getNoiseBuffer(ctx);
        const abp = ctx.createBiquadFilter();
        abp.type = 'bandpass';
        abp.frequency.value = isTenorSax ? 1900 : 2800;
        abp.Q.value = 1.6;
        const ag = ctx.createGain();
        ag.gain.value = vel * (isTenorSax ? 0.065 : 0.05);
        air.connect(abp);
        abp.connect(ag);
        ag.connect(mix);
        air.start(t);
        air.stop(tailEnd);
        nodesToStop.push(air);
      }

      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = isSuona
        ? 1350
        : isBagpipes
          ? 1250
          : isHarmonica
            ? 1680
            : isEnglishHorn
              ? 780
              : isTenorSax
                ? 450
                : isAltoSax
                  ? 620
                  : isSopranoSax
                    ? 920
                    : isBassoon
                      ? 420
                      : isSheng
                        ? 1600
                        : 1120;
      f1.Q.value = isSuona || isBagpipes ? 3.4 : isSax || isBassoon ? 1.8 : 2.8;
      f1.gain.value = isSuona || isBagpipes ? 10 : isHarmonica ? 7.5 : isSax || isBassoon ? 6.5 : isSheng ? 4.5 : 8.5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = isSuona
        ? 3050
        : isBagpipes
          ? 2550
          : isHarmonica
            ? 3250
            : isEnglishHorn
              ? 1850
              : isTenorSax
                ? 1150
                : isAltoSax
                  ? 1480
                  : isSopranoSax
                    ? 2250
                    : isBassoon
                      ? 1060
                      : isSheng
                        ? 3200
                        : 2750;
      f2.Q.value = isSuona || isBagpipes ? 2.6 : 2.2;
      f2.gain.value = isSuona || isBagpipes ? 8 : isSax ? 5.5 : isBassoon ? 4.5 : isSheng ? 3.5 : 5.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isSuona
        ? 5800
        : isBagpipes
          ? 5200
          : isHarmonica
            ? 4900
            : isBassoon
              ? 1850
              : isTenorSax
                ? 2450
                : isEnglishHorn
                  ? 2900
                  : isAltoSax
                    ? 3200
                    : isSopranoSax
                      ? 4400
                      : isSheng
                        ? 5400
                        : 4200;

      const vib = ctx.createOscillator();
      vib.frequency.value = isSuona ? 6.1 : isHarmonica ? 5.7 : isSopranoSax ? 5.6 : isTenorSax ? 4.9 : isAltoSax ? 5.3 : 5.1;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(
        isBagpipes ? 2 : isSheng ? 5 : isBassoon ? 8 : isSuona ? 28 : isSax || isHarmonica ? 19 : 12,
        t + Math.min(0.28, dur * 0.45 + 0.1)
      );
      vib.connect(vibG);
      vibG.connect(osc.detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodesToStop.push(vib);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isSuona ? 0.38 : isBagpipes ? 0.34 : isSax || isBassoon ? 0.44 : 0.38), t + Math.min(attack, dur * 0.4));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      if (isSuona) {
        const reedDrive = ctx.createWaveShaper();
        reedDrive.curve = getSoftDriveCurve(1.85);
        reedDrive.oversample = '2x';
        mix.connect(reedDrive);
        reedDrive.connect(f1);
      } else {
        mix.connect(f1);
      }
      f1.connect(f2);
      f2.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc.start(t);
      osc.stop(tailEnd);
      registerStop(env.gain, nodesToStop, release);
      break;
    }

    case 'trumpet':
    case 'muted_trumpet':
    case 'french_horn':
    case 'trombone':
    case 'tuba':
    case 'brass_section':
    case 'synth_brass': {
      const isTrumpet = instrument === 'trumpet';
      const isMutedTpt = instrument === 'muted_trumpet';
      const isTrombone = instrument === 'trombone';
      const isTuba = instrument === 'tuba';
      const isSection = instrument === 'brass_section';
      const isSynthBrass = instrument === 'synth_brass';
      const attack = isTrumpet || isMutedTpt || isSynthBrass ? 0.048 : isSection ? 0.06 : isTuba ? 0.11 : 0.085;
      const release = isTrumpet || isMutedTpt ? 0.16 : isSection || isSynthBrass ? 0.24 : 0.28;
      const tailEnd = t + dur + release + 0.14;

      const detunes = isSection
        ? [-12, -3, 4, 13]
        : isSynthBrass
          ? [-10, 0, 10]
          : isTrumpet || isMutedTpt
            ? [0, 4.5]
            : [0, -6];

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = isSynthBrass ? 2.4 : isSection ? 1.15 : isTrumpet || isMutedTpt ? 1.8 : 1.3;
      const startCut = Math.max(
        130,
        freq * (isTuba ? 1.0 : isSection ? 1.15 : isTrumpet || isMutedTpt ? 1.6 : isSynthBrass ? 1.3 : 1.15)
      );
      const bloomCut = Math.min(
        isTrumpet || isMutedTpt ? 5400 : isSection ? 2950 : isSynthBrass ? 4400 : isTrombone ? 2250 : isTuba ? 920 : 2150,
        freq * (isSection ? 3.8 + vel * 3.4 : isTrumpet || isMutedTpt || isSynthBrass ? 5.2 + vel * 4.5 : isTuba ? 2.2 + vel * 2.2 : 2.6 + vel * 2.8)
      );
      const susCut = Math.max(210, bloomCut * 0.72);
      lp.frequency.setValueAtTime(startCut, t);
      lp.frequency.exponentialRampToValueAtTime(bloomCut, t + Math.min(attack * 1.8, dur * 0.45));
      lp.frequency.exponentialRampToValueAtTime(susCut, t + Math.min(0.55, dur));

      const bell = ctx.createBiquadFilter();
      bell.type = 'peaking';
      bell.frequency.value = isMutedTpt
        ? 2950
        : isTrumpet
          ? 2100
          : isSection
            ? 560
            : isTrombone
              ? 520
              : isTuba
                ? 200
                : isSynthBrass
                  ? 1100
                  : 460;
      bell.Q.value = isMutedTpt ? 3.2 : isSection ? 1.2 : 1.7;
      bell.gain.value = isMutedTpt ? 9.0 : isTrumpet ? 6.0 : isSection ? 4.8 : 5.2;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(
        vel * (isSection ? 0.34 : isSynthBrass ? 0.28 : isTuba ? 0.56 : isMutedTpt ? 0.32 : isTrumpet ? 0.36 : 0.42),
        t + Math.min(isSection ? 0.14 : attack, dur * 0.48)
      );
      env.gain.setTargetAtTime(0.0001, t + dur, (isSection ? 0.38 : release) / 3);

      if (isMutedTpt) {
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 380;
        const air = ctx.createBiquadFilter();
        air.type = 'peaking';
        air.frequency.value = 4400;
        air.Q.value = 2.4;
        air.gain.value = 5.0;
        lp.connect(hp);
        hp.connect(bell);
        bell.connect(air);
        air.connect(env);
      } else if (isSection && vel > 0.84) {
        // Subtle warm orchestral brass saturation only on fortissimo hits
        const brassDrive = ctx.createWaveShaper();
        brassDrive.curve = getSoftDriveCurve(0.85);
        lp.connect(brassDrive);
        brassDrive.connect(bell);
        bell.connect(env);
      } else {
        lp.connect(bell);
        bell.connect(env);
      }
      env.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      const brassWave = isSection || instrument === 'french_horn' || isTrombone ? getCinemaBrassWave(ctx) : null;
      detunes.forEach((d, idx) => {
        const o = ctx.createOscillator();
        if (brassWave) {
          o.setPeriodicWave(brassWave);
        } else {
          o.type = isTuba && idx === 1 ? 'triangle' : 'sawtooth';
        }
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      if (isSection) {
        // Warm low-horn foundational body
        const hornBody = ctx.createOscillator();
        hornBody.type = 'triangle';
        hornBody.frequency.setValueAtTime(freq * 0.5, t);
        const hbg = ctx.createGain();
        hbg.gain.value = 0.28;
        hornBody.connect(hbg);
        hbg.connect(lp);
        hornBody.start(t);
        hornBody.stop(tailEnd);
        nodes.push(hornBody);
      }

      if (isTuba) {
        const sub = ctx.createOscillator();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(freq, t);
        const sg = ctx.createGain();
        sg.gain.value = 0.55;
        sub.connect(sg);
        sg.connect(env);
        sub.start(t);
        sub.stop(tailEnd);
        nodes.push(sub);
      }

      if (!isSynthBrass && !isTuba) {
        const vib = ctx.createOscillator();
        vib.frequency.value = isTrumpet || isMutedTpt ? 5.4 : 4.7;
        const vibG = ctx.createGain();
        vibG.gain.setValueAtTime(0, t);
        vibG.gain.linearRampToValueAtTime(isTrumpet || isMutedTpt ? 11 : 7, t + 0.28);
        vib.connect(vibG);
        vibG.connect((nodes[0] as OscillatorNode).detune);
        vib.start(t);
        vib.stop(tailEnd);
        nodes.push(vib);
      }

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'hammond_organ':
    case 'pipe_organ':
    case 'accordion':
    case 'bandoneon': {
      const isHammond = instrument === 'hammond_organ';
      const isPipe = instrument === 'pipe_organ';
      const isBandoneon = instrument === 'bandoneon';
      const attack = isPipe ? 0.032 : isHammond ? 0.012 : isBandoneon ? 0.036 : 0.05;
      const release = isPipe ? 0.42 : isHammond ? 0.09 : 0.16;
      const tailEnd = t + dur + release + 0.14;

      const nodesToStop: AudioScheduledSourceNode[] = [];
      const mix = ctx.createGain();

      if (isHammond) {
        const osc = ctx.createOscillator();
        osc.setPeriodicWave(getHammondWave(ctx));
        osc.frequency.setValueAtTime(freq, t);
        osc.connect(mix);
        osc.start(t);
        osc.stop(tailEnd);
        nodesToStop.push(osc);

        // Classic Hammond 3rd-harmonic percussive key click
        const perc = ctx.createOscillator();
        perc.type = 'sine';
        perc.frequency.setValueAtTime(freq * 3, t);
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(vel * 0.32, t);
        pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        perc.connect(pg);
        pg.connect(mix);
        perc.start(t);
        perc.stop(t + 0.08);
        nodesToStop.push(perc);

        // Rotary Leslie speaker vibrato + tremolo
        const leslie = ctx.createOscillator();
        leslie.frequency.value = 5.9;
        const lDet = ctx.createGain();
        lDet.gain.value = 10;
        leslie.connect(lDet);
        lDet.connect(osc.detune);
        leslie.start(t);
        leslie.stop(tailEnd);
        nodesToStop.push(leslie);
      } else if (isPipe) {
        const main = ctx.createOscillator();
        main.setPeriodicWave(getPipeOrganWave(ctx));
        main.frequency.setValueAtTime(freq, t);
        main.connect(mix);
        main.start(t);
        main.stop(tailEnd);
        nodesToStop.push(main);

        // Sub-octave 16' pedal depth
        const sub16 = ctx.createOscillator();
        sub16.type = 'sine';
        sub16.frequency.setValueAtTime(freq * 0.5, t);
        const sg = ctx.createGain();
        sg.gain.value = 0.36;
        sub16.connect(sg);
        sg.connect(mix);
        sub16.start(t);
        sub16.stop(tailEnd);
        nodesToStop.push(sub16);
      } else if (isBandoneon) {
        // Argentine Tango Bandoneon: tight focused dual bellows reeds
        [-4.5, 4.5].forEach((d, idx) => {
          const reed = ctx.createOscillator();
          reed.type = idx === 0 ? 'sawtooth' : 'square';
          reed.frequency.setValueAtTime(freq, t);
          reed.detune.setValueAtTime(d, t);
          const rg = ctx.createGain();
          rg.gain.value = idx === 0 ? 0.52 : 0.24;
          reed.connect(rg);
          rg.connect(mix);
          reed.start(t);
          reed.stop(tailEnd);
          nodesToStop.push(reed);
        });
      } else {
        // French Musette Accordion: triple detuned reeds (-11, 0, +11 cents)
        [-11, 0, 11].forEach((d, idx) => {
          const reed = ctx.createOscillator();
          reed.setPeriodicWave(getSaxWave(ctx));
          reed.frequency.setValueAtTime(freq, t);
          reed.detune.setValueAtTime(d, t);
          const rg = ctx.createGain();
          rg.gain.value = idx === 1 ? 0.5 : 0.32;
          reed.connect(rg);
          rg.connect(mix);
          reed.start(t);
          reed.stop(tailEnd);
          nodesToStop.push(reed);
        });
      }

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isPipe ? 5200 : isHammond ? 4200 : isBandoneon ? 3900 : 3400;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isPipe ? 0.34 : 0.36), t + Math.min(attack, dur * 0.4));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      if (isBandoneon) {
        const f1 = ctx.createBiquadFilter();
        f1.type = 'peaking';
        f1.frequency.value = 950;
        f1.Q.value = 2.0;
        f1.gain.value = 5.5;
        mix.connect(f1);
        f1.connect(lp);
      } else {
        mix.connect(lp);
      }
      lp.connect(env);
      env.connect(trackOut);
      registerStop(env.gain, nodesToStop, release);
      break;
    }

    // ===== Modal Metallic, Mallet & World Idiophones =====
    case 'bianzhong':
    case 'tubular_bells':
    case 'vibraphone':
    case 'celesta':
    case 'glockenspiel':
    case 'music_box':
    case 'kalimba':
    case 'handpan':
    case 'steel_drums':
    case 'marimba':
    case 'xylophone': {
      const isBianzhong = instrument === 'bianzhong';
      const isTubular = instrument === 'tubular_bells';
      const isVibe = instrument === 'vibraphone';
      const isCelesta = instrument === 'celesta';
      const isGlock = instrument === 'glockenspiel';
      const isMusicBox = instrument === 'music_box';
      const isKalimba = instrument === 'kalimba';
      const isHandpan = instrument === 'handpan';
      const isSteel = instrument === 'steel_drums';
      const isMarimba = instrument === 'marimba';
      const isXylo = instrument === 'xylophone';

      const ringDur = isBianzhong || isTubular
        ? Math.min(4.0, dur + 2.1)
        : isVibe || isHandpan
          ? Math.min(3.0, dur + 1.4)
          : isMusicBox || isCelesta || isGlock
            ? Math.min(2.4, dur + 1.1)
            : isKalimba || isSteel
              ? Math.min(1.6, dur + 0.75)
              : isXylo
                ? Math.min(0.65, dur + 0.22)
                : Math.min(1.1, dur + 0.38);

      const tailEnd = t + ringDur + 0.12;
      const modes: [ratio: number, amp: number, decaySec: number][] = isBianzhong
        ? [
            [1.0, 0.48, ringDur * 0.85],
            [1.003, 0.22, ringDur * 0.8],
            [2.01, 0.24, ringDur * 0.55],
            [2.756, 0.16, ringDur * 0.42],
            [4.07, 0.1, ringDur * 0.28],
            [5.404, 0.06, ringDur * 0.18],
          ]
        : isTubular
          ? [
              [1.0, 0.44, ringDur * 0.92],
              [2.0, 0.28, ringDur * 0.72],
              [2.76, 0.22, ringDur * 0.52],
              [3.92, 0.15, ringDur * 0.36],
              [5.4, 0.1, ringDur * 0.22],
              [6.82, 0.06, ringDur * 0.14],
            ]
          : isGlock
            ? [
                [1.0, 0.54, ringDur * 0.92],
                [2.756, 0.22, ringDur * 0.42],
                [5.404, 0.09, 0.18],
              ]
            : isCelesta
              ? [
                  [1.0, 0.56, ringDur * 0.86],
                  [2.0, 0.22, ringDur * 0.5],
                  [4.18, 0.09, 0.16],
                ]
            : isVibe
              ? [
                  [1.0, 0.52, ringDur * 0.92],
                  [3.98, 0.18, ringDur * 0.34],
                  [9.82, 0.06, 0.14],
                ]
              : isMusicBox
                ? [
                    [1.0, 0.44, ringDur * 0.88],
                    [2.0, 0.24, ringDur * 0.58],
                    [5.42, 0.14, 0.26],
                    [8.9, 0.07, 0.12],
                  ]
                : isKalimba
                  ? [
                      [1.0, 0.56, ringDur * 0.82],
                      [2.92, 0.19, 0.22],
                      [6.18, 0.08, 0.08],
                    ]
                  : isHandpan
                    ? [
                        [1.0, 0.5, ringDur * 0.9],
                        [1.0025, 0.18, ringDur * 0.84],
                        [2.0, 0.3, ringDur * 0.62],
                        [2.995, 0.22, ringDur * 0.48],
                      ]
                    : isSteel
                      ? [
                          [1.0, 0.48, ringDur * 0.78],
                          [2.0, 0.32, ringDur * 0.54],
                          [3.01, 0.18, ringDur * 0.34],
                          [4.03, 0.1, ringDur * 0.18],
                        ]
                      : isXylo
                        ? [
                            [1.0, 0.52, Math.max(0.14, ringDur * 0.65)],
                            [3.0, 0.3, 0.085],
                            [6.15, 0.12, 0.035],
                          ]
                        : [
                            [1.0, 0.56, Math.max(0.28, ringDur * 0.78)],
                            [4.0, 0.24, 0.13],
                            [9.6, 0.06, 0.045],
                          ];

      const masterModal = ctx.createGain();
      masterModal.gain.value = 1;

      const nodes: AudioScheduledSourceNode[] = [];

      if (isVibe) {
        const fan = ctx.createGain();
        fan.gain.value = 0.86;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = 0.14;
        lfo.connect(lfoDepth);
        lfoDepth.connect(fan.gain);
        masterModal.connect(fan);
        fan.connect(trackOut);
        lfo.start(t);
        lfo.stop(tailEnd);
        nodes.push(lfo);
      } else if (isKalimba) {
        const box = ctx.createBiquadFilter();
        box.type = 'peaking';
        box.frequency.value = 460;
        box.Q.value = 2.0;
        box.gain.value = 5.5;
        masterModal.connect(box);
        box.connect(trackOut);
      } else {
        masterModal.connect(trackOut);
      }

      for (const [ratio, amp, mDecay] of modes) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vel * amp, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.04, mDecay));
        osc.connect(g);
        g.connect(masterModal);
        osc.start(t);
        osc.stop(tailEnd);
        nodes.push(osc);
      }

      const strike = ctx.createBufferSource();
      strike.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isHandpan
        ? 480
        : isXylo
          ? 4900
          : isMarimba || isCelesta
            ? Math.min(2400, freq * 2.5)
            : isKalimba || isSteel
              ? 2900
              : isGlock
                ? 7200
                : isMusicBox || isTubular
                  ? 6200
                  : Math.min(5000, freq * 3.2);
      bp.Q.value = isHandpan ? 1.4 : 2.8;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(vel * (isMarimba || isXylo ? 0.2 : isHandpan ? 0.22 : isGlock ? 0.14 : 0.16), t);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + (isMusicBox || isXylo || isGlock ? 0.01 : 0.02));
      strike.connect(bp);
      bp.connect(mg);
      mg.connect(masterModal);
      strike.start(t);
      strike.stop(t + 0.026);

      registerStop(masterModal.gain, nodes, isMarimba || isXylo ? 0.2 : 0.45);
      break;
    }

    case 'timpani': {
      // Pitched orchestral kettledrum: membrane pitch-drop + harmonic drumhead modes + felt mallet thump
      const decaySec = Math.min(2.2, Math.max(0.75, dur + 0.85));
      const tailEnd = t + decaySec + 0.1;

      const masterDrum = ctx.createGain();
      masterDrum.gain.value = 1;
      masterDrum.connect(trackOut);

      const drumModes: [ratio: number, amp: number, d: number][] = [
        [1.0, 0.68, decaySec],
        [1.5, 0.26, decaySec * 0.55],
        [1.98, 0.15, decaySec * 0.35],
        [2.44, 0.08, decaySec * 0.2],
      ];

      const nodes: AudioScheduledSourceNode[] = [];
      for (const [ratio, amp, d] of drumModes) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        // Authentic tension pitch-drop on hard mallet impact
        osc.frequency.setValueAtTime(freq * ratio * (1.08 + vel * 0.1), t);
        osc.frequency.exponentialRampToValueAtTime(freq * ratio, t + 0.055);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vel * amp, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        osc.connect(g);
        g.connect(masterDrum);
        osc.start(t);
        osc.stop(tailEnd);
        nodes.push(osc);
      }

      const mallet = ctx.createBufferSource();
      mallet.buffer = getNoiseBuffer(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 650;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(vel * 0.35, t);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
      mallet.connect(lp);
      lp.connect(mg);
      mg.connect(masterDrum);
      mallet.start(t);
      mallet.stop(t + 0.05);

      registerStop(masterDrum.gain, nodes, 0.35);
      break;
    }

    // ===== Electronic & Synthesizer Family =====
    case 'synth_lead': {
      const release = 0.2;
      const tailEnd = t + dur + release + 0.1;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq, t);
      osc2.detune.setValueAtTime(11, t);

      const sub = ctx.createOscillator();
      sub.type = 'square';
      sub.frequency.setValueAtTime(freq * 0.5, t);
      const subG = ctx.createGain();
      subG.gain.value = 0.22;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.2;
      lp.frequency.setValueAtTime(Math.min(8500, freq * 8), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(450, freq * 2.6), t + 0.18);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + 0.015);
      env.gain.setTargetAtTime(0.0001, t + dur, 0.065);

      osc1.connect(lp);
      osc2.connect(lp);
      sub.connect(subG);
      subG.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      sub.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      sub.stop(tailEnd);
      registerStop(env.gain, [osc1, osc2, sub], release);
      break;
    }

    case 'synth_supersaw':
    case 'future_bass_chord': {
      const isFuture = instrument === 'future_bass_chord';
      const release = isFuture ? 0.34 : 0.28;
      const tailEnd = t + dur + release + 0.15;

      const detunes = isFuture ? [-18, -11, -5, 0, 5, 11, 18] : [-14, -7, 0, 7, 14];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = isFuture ? 2.2 : 2.4;
      lp.frequency.setValueAtTime(isFuture ? Math.max(480, freq * 1.4) : Math.min(12000, freq * 9), t);
      if (isFuture) {
        lp.frequency.exponentialRampToValueAtTime(Math.min(12500, freq * (8 + vel * 6)), t + Math.min(0.16, dur * 0.45));
        lp.frequency.exponentialRampToValueAtTime(Math.max(700, freq * 2.8), t + Math.min(0.6, dur + 0.1));
      } else {
        lp.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 3), t + 0.22);
      }

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isFuture ? 0.2 : 0.24), t + (isFuture ? 0.032 : 0.012));
      env.gain.setTargetAtTime(vel * (isFuture ? 0.16 : 0.17), t + 0.04, 0.09);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      const nodes: AudioScheduledSourceNode[] = [];
      if (isFuture) {
        // Future Bass pumping filter wobble LFO + warm sub triangle
        const pump = ctx.createOscillator();
        pump.frequency.value = 5.5;
        const pGain = ctx.createGain();
        pGain.gain.value = 450;
        pump.connect(pGain);
        pGain.connect(lp.frequency);
        pump.start(t);
        pump.stop(tailEnd);
        nodes.push(pump);

        const sub = ctx.createOscillator();
        sub.type = 'triangle';
        sub.frequency.setValueAtTime(freq, t);
        const sg = ctx.createGain();
        sg.gain.value = 0.26;
        sub.connect(sg);
        sg.connect(env);
        sub.start(t);
        sub.stop(tailEnd);
        nodes.push(sub);
      }

      lp.connect(env);
      env.connect(trackOut);

      detunes.forEach((d) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'phonk_cowbell': {
      // Drift Phonk pitched 808 cowbell melody: twin squares (1 : 1.4815) -> bandpass + saturated punch
      const release = 0.14;
      const hitDur = Math.min(0.45, Math.max(0.18, dur));
      const tailEnd = t + hitDur + release;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(5600, freq * 1.9);
      bp.Q.value = 2.2;

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(9);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + 0.003);
      env.gain.exponentialRampToValueAtTime(vel * 0.12, t + 0.065);
      env.gain.exponentialRampToValueAtTime(0.0008, t + hitDur);

      bp.connect(drive);
      drive.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'square';
      o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.setValueAtTime(freq * 1.4815, t);
      o1.connect(bp);
      o2.connect(bp);
      o1.start(t);
      o2.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      registerStop(env.gain, [o1, o2], release);
      break;
    }

    case 'synth_arp_bell': {
      // Crisp Synthwave / EDM arpeggio bell: snappy FM chime + bright filter pluck
      const release = 0.45;
      const tailEnd = t + Math.min(1.6, dur + release + 0.25);

      const car = ctx.createOscillator();
      car.type = 'triangle';
      car.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2.0, t);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(freq * (1.8 + vel * 2.4), t);
      mg.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.05), t + 0.22);
      mod.connect(mg);
      mg.connect(car.frequency);

      const mod2 = ctx.createOscillator();
      mod2.type = 'sine';
      mod2.frequency.setValueAtTime(freq * 3.5, t);
      const mg2 = ctx.createGain();
      mg2.gain.setValueAtTime(freq * 1.1, t);
      mg2.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
      mod2.connect(mg2);
      mg2.connect(car.frequency);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + 0.004);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.06), t + Math.max(0.24, dur * 0.85));
      env.gain.setTargetAtTime(0.0001, t + Math.max(0.26, dur), release / 3);

      car.connect(env);
      env.connect(trackOut);
      car.start(t);
      mod.start(t);
      mod2.start(t);
      car.stop(tailEnd);
      mod.stop(tailEnd);
      mod2.stop(tailEnd);
      registerStop(env.gain, [car, mod, mod2], release);
      break;
    }

    case 'synth_pluck': {
      // Snappy Future Bass / Tropical House resonant pluck
      const release = 0.26;
      const tailEnd = t + Math.min(1.4, dur + release + 0.2);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.8;
      lp.frequency.setValueAtTime(Math.min(13000, freq * (8 + vel * 8)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.65), t + 0.11);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.36, t + 0.004);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, vel * 0.05), t + Math.max(0.22, dur * 0.85));
      env.gain.setTargetAtTime(0.0001, t + Math.max(0.24, dur), release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, t);
      o1.detune.setValueAtTime(-6, t);

      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.setValueAtTime(freq, t);
      o2.detune.setValueAtTime(6, t);

      o1.connect(lp);
      o2.connect(lp);
      o1.start(t);
      o2.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      registerStop(env.gain, [o1, o2], release);
      break;
    }

    case 'synth_pad': {
      const attack = Math.min(0.32, dur * 0.45);
      const release = 0.65;
      const tailEnd = t + dur + release + 0.2;

      const detunes = [-12, 0, 12];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(Math.max(500, freq * 1.8), t);
      lp.frequency.linearRampToValueAtTime(Math.min(4800, freq * 4.5), t + Math.min(0.9, dur));
      lp.frequency.linearRampToValueAtTime(Math.max(450, freq * 1.8), tailEnd);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.22, t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const oscs = detunes.map((d, idx) => {
        const o = ctx.createOscillator();
        o.type = idx === 1 ? 'triangle' : 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        return o;
      });
      registerStop(env.gain, oscs, release);
      break;
    }

    case 'synth_warm_pad': {
      const attack = Math.min(0.5, dur * 0.5);
      const release = 0.9;
      const tailEnd = t + dur + release + 0.25;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.9;
      lp.frequency.setValueAtTime(Math.max(420, freq * 1.2), t);
      lp.frequency.linearRampToValueAtTime(Math.min(3200, freq * 3.2), t + Math.min(1.2, dur));
      lp.frequency.linearRampToValueAtTime(Math.max(420, freq * 1.2), tailEnd);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.18, t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const oscs = [-9, 0, 9].map((d, idx) => {
        const o = ctx.createOscillator();
        o.type = idx === 1 ? 'sine' : 'triangle';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        return o;
      });
      registerStop(env.gain, oscs, release);
      break;
    }

    case 'lead_vocal_soprano':
    case 'lead_vocal_tenor':
    case 'pop_female_vocal':
    case 'pop_male_vocal':
    case 'vocal_alto_hum':
    case 'vocal_chop_lead':
    case 'choir_pad': {
      // Vocal Formant Synthesis: Solo Female / Male / Pop / Alto Hum / EDM Chop / Ethereal Choir
      const isChoir = instrument === 'choir_pad';
      const isTenor = instrument === 'lead_vocal_tenor';
      const isPopFemale = instrument === 'pop_female_vocal';
      const isPopMale = instrument === 'pop_male_vocal';
      const isAltoHum = instrument === 'vocal_alto_hum';
      const isVocalChop = instrument === 'vocal_chop_lead';
      const attack = isChoir
        ? Math.min(0.45, dur * 0.45 + 0.08)
        : isVocalChop
          ? 0.01
          : isAltoHum
            ? Math.min(0.11, dur * 0.4 + 0.03)
            : Math.min(0.09, dur * 0.35 + 0.02);
      const release = isChoir ? 0.78 : isVocalChop ? 0.09 : 0.24;
      const tailEnd = t + dur + release + 0.2;

      const sourceBus = ctx.createGain();
      sourceBus.gain.value = isChoir ? 0.55 : isAltoHum ? 0.5 : 0.66;

      const formantSum = ctx.createGain();
      const formants: [hz: number, q: number, gain: number][] = isChoir
        ? [
            [650, 4.5, 1.0],
            [1080, 5.5, 0.78],
            [2650, 7.0, 0.36],
          ]
        : isVocalChop
          ? [
              [880, 3.6, 1.0],
              [1650, 4.8, 0.85],
              [3200, 5.6, 0.48],
            ]
          : isAltoHum
            ? [
                [360, 3.5, 1.0],
                [820, 4.6, 0.65],
                [2150, 6.0, 0.2],
              ]
            : isPopFemale
              ? [
                  [780, 3.8, 1.0],
                  [1380, 5.0, 0.82],
                  [3150, 6.2, 0.42],
                ]
              : isPopMale
                ? [
                    [540, 3.8, 1.0],
                    [1080, 4.8, 0.78],
                    [2620, 5.8, 0.38],
                  ]
                : isTenor
                  ? [
                      [480, 3.8, 1.0],
                      [980, 4.8, 0.75],
                      [2450, 6.0, 0.34],
                    ]
                  : [
                      // Soprano Ah/Ooh warm vocal formants
                      [740, 4.0, 1.0],
                      [1240, 5.2, 0.76],
                      [2920, 6.5, 0.36],
                    ];

      for (const [fHz, q, gVal] of formants) {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = fHz;
        bp.Q.value = q;
        const fg = ctx.createGain();
        fg.gain.value = gVal;
        sourceBus.connect(bp);
        bp.connect(fg);
        fg.connect(formantSum);
      }

      const nodes: AudioScheduledSourceNode[] = [];

      if (isChoir) {
        [-10, 0, 10].forEach((d) => {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(freq, t);
          o.detune.setValueAtTime(d, t);
          o.connect(sourceBus);
          o.start(t);
          o.stop(tailEnd);
          nodes.push(o);
        });
      } else {
        const glottis = ctx.createOscillator();
        glottis.type = isAltoHum ? 'triangle' : 'sawtooth';
        const scoop = isVocalChop ? 0.92 : isPopFemale || isPopMale ? 0.986 : 0.982;
        const scoopSec = isVocalChop ? 0.028 : 0.06;
        glottis.frequency.setValueAtTime(freq * scoop, t);
        glottis.frequency.exponentialRampToValueAtTime(freq, t + scoopSec);
        glottis.connect(sourceBus);
        glottis.start(t);
        glottis.stop(tailEnd);
        nodes.push(glottis);

        const body = ctx.createOscillator();
        body.type = 'sine';
        body.frequency.setValueAtTime(freq * scoop, t);
        body.frequency.exponentialRampToValueAtTime(freq, t + scoopSec);
        const bg = ctx.createGain();
        bg.gain.value = isAltoHum ? 0.52 : 0.28;
        body.connect(bg);
        bg.connect(formantSum);
        body.start(t);
        body.stop(tailEnd);
        nodes.push(body);

        if (!isVocalChop) {
          const vib = ctx.createOscillator();
          vib.frequency.value = isTenor || isPopMale ? 5.2 : isAltoHum ? 4.8 : 5.6;
          const vg = ctx.createGain();
          vg.gain.setValueAtTime(0, t);
          vg.gain.linearRampToValueAtTime(
            isAltoHum ? 11 : isPopFemale || isPopMale ? 15 : isTenor ? 18 : 22,
            t + Math.min(0.32, dur * 0.5 + 0.1)
          );
          vib.connect(vg);
          vg.connect(glottis.detune);
          vg.connect(body.detune);
          vib.start(t);
          vib.stop(tailEnd);
          nodes.push(vib);
        }

        const breath = ctx.createBufferSource();
        breath.buffer = getNoiseBuffer(ctx);
        const bBp = ctx.createBiquadFilter();
        bBp.type = 'bandpass';
        bBp.frequency.value = isTenor || isPopMale ? 2250 : isAltoHum ? 1650 : 3400;
        bBp.Q.value = 1.6;
        const bG = ctx.createGain();
        bG.gain.value = vel * (isAltoHum ? 0.032 : isPopFemale ? 0.075 : 0.055);
        breath.connect(bBp);
        bBp.connect(bG);
        bG.connect(formantSum);
        breath.start(t);
        breath.stop(tailEnd);
        nodes.push(breath);
      }

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isChoir ? 0.46 : isVocalChop ? 0.56 : 0.52), t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      if (isAltoHum) {
        const humLp = ctx.createBiquadFilter();
        humLp.type = 'lowpass';
        humLp.frequency.value = 1950;
        formantSum.connect(humLp);
        humLp.connect(env);
      } else if (isVocalChop) {
        const sat = ctx.createWaveShaper();
        sat.curve = getSoftDriveCurve(2.5);
        formantSum.connect(sat);
        sat.connect(env);
      } else {
        formantSum.connect(env);
      }
      env.connect(trackOut);
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'glass_pad': {
      // Crystal ambient pad: shimmering upper harmonics + warm velvet sine/triangle wash
      const attack = Math.min(0.45, dur * 0.45 + 0.08);
      const release = 0.95;
      const tailEnd = t + dur + release + 0.25;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.28, t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(freq, t);

      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 2.002, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.36;

      const o3 = ctx.createOscillator();
      o3.type = 'sine';
      o3.frequency.setValueAtTime(freq * 3.005, t);
      const g3 = ctx.createGain();
      g3.gain.value = 0.16;

      o1.connect(env);
      o2.connect(g2);
      g2.connect(env);
      o3.connect(g3);
      g3.connect(env);
      o1.start(t);
      o2.start(t);
      o3.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      o3.stop(tailEnd);
      registerStop(env.gain, [o1, o2, o3], release);
      break;
    }

    case 'synth_reese_bass': {
      // Dark wide-detuned rolling Reese bass
      const release = 0.22;
      const tailEnd = t + dur + release + 0.12;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2.2;
      lp.frequency.setValueAtTime(Math.min(1100, freq * 5.2), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(150, freq * 2.1), t + Math.min(0.4, dur));

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(5);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + 0.018);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(drive);
      drive.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, t);
      o1.detune.setValueAtTime(-22, t);

      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(freq, t);
      o2.detune.setValueAtTime(22, t);

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);
      const sg = ctx.createGain();
      sg.gain.value = 0.55;

      o1.connect(lp);
      o2.connect(lp);
      sub.connect(sg);
      sg.connect(env);

      o1.start(t);
      o2.start(t);
      sub.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      sub.stop(tailEnd);
      registerStop(env.gain, [o1, o2, sub], release);
      break;
    }

    case 'synth_fm_bell': {
      const release = 0.9;
      const tailEnd = t + dur + release + 0.2;

      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 3.5, t);

      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * 2.2, t);
      modGain.gain.exponentialRampToValueAtTime(Math.max(1, freq * 0.08), t + 0.5);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.3, t + 0.004);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, vel * 0.02), t + Math.max(0.35, dur));
      env.gain.setTargetAtTime(0.0001, t + Math.max(0.4, dur), release / 3);

      carrier.connect(env);
      env.connect(trackOut);
      carrier.start(t);
      mod.start(t);
      carrier.stop(tailEnd);
      mod.stop(tailEnd);
      registerStop(env.gain, [carrier, mod], release);
      break;
    }

    case 'synth_sub_bass': {
      const release = 0.18;
      const tailEnd = t + dur + release + 0.1;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);

      const sq = ctx.createOscillator();
      sq.type = 'square';
      sq.frequency.setValueAtTime(freq, t);
      const sqGain = ctx.createGain();
      sqGain.gain.value = 0.18;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(1400, freq * 6), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 1.6), t + 0.12);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + 0.008);
      env.gain.setTargetAtTime(vel * 0.3, t + 0.02, 0.12);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      sub.connect(lp);
      sq.connect(sqGain);
      sqGain.connect(lp);
      lp.connect(env);
      env.connect(trackOut);
      sub.start(t);
      sq.start(t);
      sub.stop(tailEnd);
      sq.stop(tailEnd);
      registerStop(env.gain, [sub, sq], release);
      break;
    }

    case 'synth_acid_bass': {
      // Classic TB-303 squelchy high-resonance lowpass sweep + soft analog drive
      const release = 0.14;
      const tailEnd = t + dur + release + 0.08;

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 8.5;
      lp.frequency.setValueAtTime(Math.min(4800, freq * (5 + vel * 12)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(160, freq * 1.5), t + Math.min(0.22, dur * 0.8 + 0.06));

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(8);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + 0.005);
      env.gain.exponentialRampToValueAtTime(vel * 0.24, t + Math.min(0.24, dur));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      osc.connect(lp);
      lp.connect(drive);
      drive.connect(env);
      env.connect(trackOut);

      osc.start(t);
      osc.stop(tailEnd);
      registerStop(env.gain, [osc], release);
      break;
    }

    case 'chiptune_lead':
    case 'chiptune_square': {
      // Retro 8-bit 25% pulse (NES) or 50% square wave (GameBoy)
      const isSq50 = instrument === 'chiptune_square';
      const release = 0.08;
      const tailEnd = t + dur + release + 0.05;

      const osc = ctx.createOscillator();
      if (isSq50) {
        osc.type = 'square';
      } else {
        osc.setPeriodicWave(getPulse25Wave(ctx));
      }
      osc.frequency.setValueAtTime(freq, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = isSq50 ? 6.0 : 6.5;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(isSq50 ? 8 : 12, t + 0.18);
      vib.connect(vibG);
      vibG.connect(osc.detune);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isSq50 ? 6800 : 7200;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isSq50 ? 0.25 : 0.28), t + 0.003);
      env.gain.setValueAtTime(vel * (isSq50 ? 0.22 : 0.24), t + Math.max(0.02, dur - 0.015));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.5);

      osc.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc.start(t);
      vib.start(t);
      osc.stop(tailEnd);
      vib.stop(tailEnd);
      registerStop(env.gain, [osc, vib], release);
      break;
    }

    // ============================================================
    // Extended Timbres：宽 / 暗 / 暖 / 氛围向音色
    // ============================================================

    case 'soft_string_pad': {
      // 加弱音器的弦乐群：慢起音、低通压暗、多层微失谐形成宽声场
      const release = 1.15;
      const tailEnd = t + dur + release + 0.1;
      const attack = Math.min(0.75, 0.28 + dur * 0.22);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.6;
      lp.frequency.setValueAtTime(Math.min(900, freq * 2.2), t);
      lp.frequency.linearRampToValueAtTime(Math.min(2600, freq * (3.4 + vel * 2.2)), t + attack);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.3, t + attack);
      env.gain.setTargetAtTime(vel * 0.2, t + attack, 0.35);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      lp.connect(env);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      [-9, -3, 4, 11].forEach((cents) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'analog_string_machine': {
      // Solina 风格三段分频弦乐：16' + 8' + 4' 三组锯齿叠加 + 合唱感低通
      const release = 0.75;
      const tailEnd = t + dur + release + 0.08;
      const attack = Math.min(0.42, 0.1 + dur * 0.16);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.4;
      lp.frequency.setValueAtTime(Math.min(1100, freq * 3), t);
      lp.frequency.linearRampToValueAtTime(Math.min(4200, freq * (4.5 + vel * 3)), t + attack + 0.12);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.26, t + attack);
      env.gain.setTargetAtTime(vel * 0.19, t + attack, 0.4);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      const ratios = [0.5, 1, 2];
      const gains = [0.5, 1, 0.42];
      ratios.forEach((ratio, i) => {
        [-6, 7].forEach((cents) => {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.setValueAtTime(freq * ratio, t);
          o.detune.setValueAtTime(cents, t);
          const g = ctx.createGain();
          g.gain.value = gains[i] * 0.5;
          o.connect(g);
          g.connect(lp);
          o.start(t);
          o.stop(tailEnd);
          nodes.push(o);
        });
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'choir_aah': {
      // 人声 "Ah"：三共振峰带通叠加 + 气声 + 延迟颤音
      const release = 0.85;
      const tailEnd = t + dur + release + 0.1;
      const attack = Math.min(0.55, 0.16 + dur * 0.2);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + attack);
      env.gain.setTargetAtTime(vel * 0.26, t + attack, 0.45);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const src = ctx.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(freq, t);
      const src2 = ctx.createOscillator();
      src2.type = 'sawtooth';
      src2.frequency.setValueAtTime(freq, t);
      src2.detune.setValueAtTime(8, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.2;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(7, t + 0.6);
      vib.connect(vibG);
      vibG.connect(src.detune);
      vibG.connect(src2.detune);

      const mix = ctx.createGain();
      mix.gain.value = 0.5;
      src.connect(mix);
      src2.connect(mix);

      // 元音 "Ah" 的前三个共振峰
      const formants: [number, number, number][] = [
        [800, 1.0, 90],
        [1150, 0.62, 110],
        [2900, 0.3, 160],
      ];
      const nodes: OscillatorNode[] = [src, src2, vib];
      formants.forEach(([f0, gainv, q]) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = Math.min(5200, f0 * (0.85 + vel * 0.3));
        bp.Q.value = Math.max(2, f0 / q);
        const g = ctx.createGain();
        g.gain.value = gainv;
        mix.connect(bp);
        bp.connect(g);
        g.connect(env);
      });

      // 气声
      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      const breathBp = ctx.createBiquadFilter();
      breathBp.type = 'bandpass';
      breathBp.frequency.value = 1800;
      breathBp.Q.value = 0.9;
      const breathG = ctx.createGain();
      breathG.gain.setValueAtTime(0.0001, t);
      breathG.gain.linearRampToValueAtTime(0.05 + vel * 0.05, t + attack);
      breathG.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      breath.connect(breathBp);
      breathBp.connect(breathG);
      breathG.connect(env);

      src.start(t);
      src2.start(t);
      vib.start(t);
      breath.start(t);
      [src, src2, vib].forEach((n) => n.stop(tailEnd));
      breath.stop(tailEnd);
      registerStop(env.gain, [...nodes, breath], release);
      break;
    }

    case 'vocal_oh_pad': {
      // 人声 "Oh"：更低更暗的共振峰，鼻音感强
      const release = 0.95;
      const tailEnd = t + dur + release + 0.1;
      const attack = Math.min(0.62, 0.2 + dur * 0.2);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.36, t + attack);
      env.gain.setTargetAtTime(vel * 0.24, t + attack, 0.5);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const src = ctx.createOscillator();
      src.type = 'sawtooth';
      src.frequency.setValueAtTime(freq, t);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);

      const mix = ctx.createGain();
      mix.gain.value = 0.42;
      src.connect(mix);
      sub.connect(mix);

      const formants: [number, number, number][] = [
        [450, 1.0, 70],
        [800, 0.55, 90],
        [2830, 0.18, 200],
      ];
      formants.forEach(([f0, gainv, q]) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = f0;
        bp.Q.value = Math.max(2, f0 / q);
        const g = ctx.createGain();
        g.gain.value = gainv;
        mix.connect(bp);
        bp.connect(g);
        g.connect(env);
      });

      src.start(t);
      sub.start(t);
      src.stop(tailEnd);
      sub.stop(tailEnd);
      registerStop(env.gain, [src, sub], release);
      break;
    }

    case 'bowed_glass': {
      // 弓弦玻璃琴：近乎纯正弦 + 极慢起音 + 弓毛摩擦噪声
      const release = 1.3;
      const tailEnd = t + dur + release + 0.12;
      const attack = Math.min(0.5, 0.14 + dur * 0.18);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.4, t + attack);
      env.gain.setTargetAtTime(vel * 0.33, t + attack, 0.5);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const vib = ctx.createOscillator();
      vib.frequency.value = 4.6;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(6, t + 0.5);
      vib.connect(vibG);

      const nodes: OscillatorNode[] = [vib];
      [1, 2.004, 3.011].forEach((ratio, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * ratio, t);
        vibG.connect(o.detune);
        const g = ctx.createGain();
        g.gain.value = [1, 0.16, 0.06][i];
        o.connect(g);
        g.connect(env);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      const bowBp = ctx.createBiquadFilter();
      bowBp.type = 'bandpass';
      bowBp.frequency.value = Math.min(4200, freq * 3.1);
      bowBp.Q.value = 5;
      const bowG = ctx.createGain();
      bowG.gain.setValueAtTime(0.0001, t);
      bowG.gain.linearRampToValueAtTime(0.035 + vel * 0.03, t + attack);
      bowG.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      bow.connect(bowBp);
      bowBp.connect(bowG);
      bowG.connect(env);

      vib.start(t);
      bow.start(t);
      bow.stop(tailEnd);
      registerStop(env.gain, [...nodes, bow], release);
      break;
    }

    case 'tape_piano': {
      // 磁带暖钢琴：低通 + 缓慢音高抖动（wow）+ 温和饱和
      const release = 0.5;
      const tailEnd = t + Math.min(3.2, dur + release);
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 0.55 + Math.random() * 0.4;
      const wobbleAmt = ctx.createGain();
      wobbleAmt.gain.value = 7;
      wobble.connect(wobbleAmt);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.9;
      lp.frequency.setValueAtTime(Math.min(4200, freq * (2.6 + vel * 3.4)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 1.5), t + Math.min(1.6, dur + 0.4));

      const sat = ctx.createWaveShaper();
      sat.curve = getSoftDriveCurve(2.6);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.46, t + 0.011);
      env.gain.exponentialRampToValueAtTime(vel * 0.2, t + Math.min(0.55, dur * 0.7 + 0.16));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.2);

      lp.connect(sat);
      sat.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(freq, t);
      wobbleAmt.connect(o1.detune);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 2.001, t);
      wobbleAmt.connect(o2.detune);
      const g2 = ctx.createGain();
      g2.gain.value = 0.22;
      o1.connect(lp);
      o2.connect(g2);
      g2.connect(lp);

      o1.start(t);
      o2.start(t);
      wobble.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      wobble.stop(tailEnd);
      registerStop(env.gain, [o1, o2, wobble], release);
      break;
    }

    case 'rhodes_pad': {
      // Rhodes 和声铺底：FM 音叉音 + 颤音（电钢的经典"星芒"感）
      const release = 0.6;
      const tailEnd = t + dur + release + 0.1;

      const modEnv = ctx.createGain();
      modEnv.gain.setValueAtTime(freq * (1.4 + vel * 2.2), t);
      modEnv.gain.exponentialRampToValueAtTime(Math.max(2, freq * 0.08), t + 0.7);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 2, t);
      mod.connect(modEnv);

      const car = ctx.createOscillator();
      car.type = 'sine';
      car.frequency.setValueAtTime(freq, t);
      modEnv.connect(car.frequency);

      const trem = ctx.createOscillator();
      trem.frequency.value = 4.8;
      const tremG = ctx.createGain();
      tremG.gain.value = 0.12;
      trem.connect(tremG);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.4, t + 0.014);
      env.gain.setTargetAtTime(vel * 0.24, t + 0.02, 0.42);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      tremG.connect(env.gain);

      car.connect(env);
      env.connect(trackOut);

      mod.start(t);
      car.start(t);
      trem.start(t);
      mod.stop(tailEnd);
      car.stop(tailEnd);
      trem.stop(tailEnd);
      registerStop(env.gain, [mod, car, trem], release);
      break;
    }

    case 'bass_flute': {
      // 低音长笛：气声丰厚、低通柔和、慢起音
      const release = 0.34;
      const tailEnd = t + dur + release + 0.06;
      const attack = Math.min(0.16, 0.03 + dur * 0.1);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(2400, freq * (2.4 + vel * 3)), t);
      lp.frequency.setTargetAtTime(Math.min(1400, freq * 2), t + attack, 0.25);
      lp.Q.value = 0.8;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + attack);
      env.gain.setTargetAtTime(vel * 0.3, t + attack, 0.18);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const tone = ctx.createOscillator();
      tone.type = 'sine';
      tone.frequency.setValueAtTime(freq, t);
      const sq = ctx.createOscillator();
      sq.type = 'triangle';
      sq.frequency.setValueAtTime(freq, t);
      const sqG = ctx.createGain();
      sqG.gain.value = 0.3;

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.1;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(9, t + 0.35);
      vib.connect(vibG);
      vibG.connect(tone.detune);
      vibG.connect(sq.detune);

      tone.connect(lp);
      sq.connect(sqG);
      sqG.connect(lp);
      lp.connect(env);

      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      const bbp = ctx.createBiquadFilter();
      bbp.type = 'bandpass';
      bbp.frequency.value = Math.min(3200, freq * 4 + 600);
      bbp.Q.value = 1.1;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(0.055 + vel * 0.05, t + attack);
      bg.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      breath.connect(bbp);
      bbp.connect(bg);
      bg.connect(env);

      tone.start(t);
      sq.start(t);
      vib.start(t);
      breath.start(t);
      [tone, sq, vib].forEach((n) => n.stop(tailEnd));
      breath.stop(tailEnd);
      registerStop(env.gain, [tone, sq, vib, breath], release);
      break;
    }

    case 'duduk': {
      // 嘟嘟克：沙哑双簧质感 —— 锯齿 + 强共振峰 + 起音下滑
      const release = 0.3;
      const tailEnd = t + dur + release + 0.08;
      const attack = Math.min(0.14, 0.035 + dur * 0.08);

      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.965, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.12, attack + 0.05));

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.6;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(14, t + 0.32);
      vib.connect(vibG);
      vibG.connect(osc.detune);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + attack);
      env.gain.setTargetAtTime(vel * 0.26, t + attack, 0.2);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      // 双簧管的沙哑来自 1.1 kHz 附近强共振
      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = Math.min(2200, 1100 * (0.8 + vel * 0.5));
      f1.Q.value = 2.6;
      f1.gain.value = 9;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.min(4200, freq * 6 + 900);

      const rasp = ctx.createWaveShaper();
      rasp.curve = getSoftDriveCurve(1.8);

      osc.connect(f1);
      f1.connect(lp);
      lp.connect(rasp);
      rasp.connect(env);

      osc.start(t);
      vib.start(t);
      osc.stop(tailEnd);
      vib.stop(tailEnd);
      registerStop(env.gain, [osc, vib], release);
      break;
    }

    case 'bansuri': {
      // 班苏里竹笛：柔美气声 + 轻微滑入 + 温暖低通
      const release = 0.28;
      const tailEnd = t + dur + release + 0.06;
      const attack = Math.min(0.13, 0.035 + dur * 0.07);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.955, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.14, attack + 0.07));

      const h2 = ctx.createOscillator();
      h2.type = 'triangle';
      h2.frequency.setValueAtTime(freq * 2, t);
      const h2g = ctx.createGain();
      h2g.gain.value = 0.14;

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.4;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(10, t + 0.4);
      vib.connect(vibG);
      vibG.connect(osc.detune);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.4, t + attack);
      env.gain.setTargetAtTime(vel * 0.3, t + attack, 0.22);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      osc.connect(env);
      h2.connect(h2g);
      h2g.connect(env);

      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(4600, freq * 3.2 + 900);
      bp.Q.value = 0.8;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(0.07 + vel * 0.055, t + attack);
      bg.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      breath.connect(bp);
      bp.connect(bg);
      bg.connect(env);

      osc.start(t);
      h2.start(t);
      vib.start(t);
      breath.start(t);
      [osc, h2, vib].forEach((n) => n.stop(tailEnd));
      breath.stop(tailEnd);
      registerStop(env.gain, [osc, h2, vib, breath], release);
      break;
    }

    case 'hammered_dulcimer': {
      // 击弦大扬琴：双弦微失谐 + 明亮击槌瞬态 + 中等衰减
      const release = 0.45;
      const tailEnd = t + Math.min(2.6, dur + release);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(9000, freq * (4 + vel * 6)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.8), t + Math.min(1.2, dur + 0.3));
      lp.Q.value = 1.1;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + 0.004);
      env.gain.exponentialRampToValueAtTime(vel * 0.16, t + Math.min(0.6, dur + 0.2));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      [0, 7].forEach((cents) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      const hi = ctx.createOscillator();
      hi.type = 'sine';
      hi.frequency.setValueAtTime(freq * 3.01, t);
      const hiG = ctx.createGain();
      hiG.gain.setValueAtTime(0.22, t);
      hiG.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      hi.connect(hiG);
      hiG.connect(env);
      hi.start(t);
      hi.stop(tailEnd);
      nodes.push(hi);
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'autoharp': {
      // 自动竖琴：整弦扫鸣的齐特琴质感，快起音 + 宽而柔的余韵
      const release = 0.8;
      const tailEnd = t + Math.min(3, dur + release);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(5200, freq * (3 + vel * 3.6)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(360, freq * 1.4), t + Math.min(1.4, dur + 0.4));
      lp.Q.value = 0.8;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.3, t + 0.009);
      env.gain.exponentialRampToValueAtTime(vel * 0.13, t + Math.min(0.8, dur + 0.25));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      [-11, -4, 3, 10].forEach((cents, i) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq * (i === 3 ? 2 : 1), t);
        o.detune.setValueAtTime(cents, t);
        const g = ctx.createGain();
        g.gain.value = i === 3 ? 0.24 : 0.42;
        o.connect(g);
        g.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'harp_harmonics': {
      // 竖琴泛音：高八度 + 纯正弦的玻璃光泽，短瞬态长余韵
      const release = 0.9;
      const tailEnd = t + Math.min(3.4, dur + release);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.26, t + 0.006);
      env.gain.exponentialRampToValueAtTime(vel * 0.1, t + Math.min(0.9, dur + 0.3));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      [2, 3, 4].forEach((ratio, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * ratio * (1 + (i - 1) * 0.0008), t);
        const g = ctx.createGain();
        g.gain.value = [1, 0.3, 0.12][i];
        o.connect(g);
        g.connect(env);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'singing_bowl': {
      // 颂钵：非谐模态 + 缓慢拍频 + 极长尾音
      const release = 2.6;
      const tailEnd = t + Math.max(dur, 1.6) + release;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + 0.02);
      env.gain.setTargetAtTime(vel * 0.2, t + 0.05, 1.1);
      env.gain.setTargetAtTime(0.0001, t + Math.max(dur, 1.2), release / 3);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      // 真实颂钵的模态比：1 / 2.72 / 5.15 / 8.36
      const modes: [number, number][] = [
        [1, 1],
        [2.72, 0.4],
        [5.15, 0.18],
        [8.36, 0.08],
      ];
      modes.forEach(([ratio, g], i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * ratio, t);
        // 每个模态轻微失谐形成缓慢拍频（颂钵的"嗡"呼吸）
        o.detune.setValueAtTime((i % 2 === 0 ? 1 : -1) * (3 + i * 2), t);
        const gain = ctx.createGain();
        gain.gain.value = g * 0.5;
        o.connect(gain);
        gain.connect(env);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'waterphone': {
      // 水琴：非谐金属齿 + 水位弯曲 + 摩擦噪声扫频
      const release = 2.2;
      const tailEnd = t + Math.max(dur, 1.2) + release;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.3, t + 0.012);
      env.gain.setTargetAtTime(vel * 0.14, t + 0.03, 0.8);
      env.gain.setTargetAtTime(0.0001, t + Math.max(dur, 1), release / 3);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      // 非整数比的金属齿列，带缓慢下弯（水声）
      const ratios = [1, 1.47, 2.09, 2.83, 3.91];
      ratios.forEach((ratio, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * ratio * 1.03, t);
        o.frequency.exponentialRampToValueAtTime(freq * ratio * 0.94, t + 1.1 + i * 0.15);
        const g = ctx.createGain();
        g.gain.value = 0.5 / (i + 1);
        o.connect(g);
        g.connect(env);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const friction = ctx.createBufferSource();
      friction.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(Math.min(6800, freq * 6 + 900), t);
      bp.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.2), t + 1.4);
      bp.Q.value = 7;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(0.09 + vel * 0.05, t + 0.02);
      ng.gain.setTargetAtTime(0.0001, t + 0.5, 0.6);
      friction.connect(bp);
      bp.connect(ng);
      ng.connect(env);

      friction.start(t);
      friction.stop(tailEnd);
      registerStop(env.gain, [...nodes, friction], release);
      break;
    }

    case 'wind_chimes': {
      // 风铃：3 根错拍金属管，短促高频闪烁
      const release = 1.1;
      const tailEnd = t + Math.max(dur, 0.4) + release;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.22, t + 0.003);
      env.gain.setTargetAtTime(vel * 0.06, t + 0.02, 0.28);
      env.gain.setTargetAtTime(0.0001, t + Math.max(dur, 0.25), release / 3);
      env.connect(trackOut);

      const nodes: OscillatorNode[] = [];
      [1, 2.76, 5.4].forEach((ratio, i) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq * ratio, t + i * 0.012);
        o.detune.setValueAtTime((Math.random() - 0.5) * 14, t);
        const g = ctx.createGain();
        g.gain.value = [1, 0.42, 0.2][i];
        o.connect(g);
        g.connect(env);
        o.start(t + i * 0.012);
        o.stop(tailEnd);
        nodes.push(o);
      });
      registerStop(env.gain, nodes, release);
      break;
    }

    case 'kalimba_soft': {
      // 拇指琴：簧片基频 + 微三倍泛音 + 快速轻微音高下坠
      const release = 0.4;
      const tailEnd = t + Math.min(2.2, dur + release);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.4, t + 0.005);
      env.gain.exponentialRampToValueAtTime(vel * 0.14, t + Math.min(0.55, dur + 0.2));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(freq * 1.012, t);
      o1.frequency.exponentialRampToValueAtTime(freq, t + 0.045);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 3.002, t);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.2, t);
      g2.gain.exponentialRampToValueAtTime(0.002, t + 0.3);

      const wood = ctx.createBufferSource();
      wood.buffer = getNoiseBuffer(ctx);
      const wbp = ctx.createBiquadFilter();
      wbp.type = 'bandpass';
      wbp.frequency.value = 2200;
      wbp.Q.value = 2.5;
      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.15, t);
      wg.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

      o1.connect(env);
      o2.connect(g2);
      g2.connect(env);
      wood.connect(wbp);
      wbp.connect(wg);
      wg.connect(env);

      o1.start(t);
      o2.start(t);
      wood.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      wood.stop(tailEnd);
      registerStop(env.gain, [o1, o2, wood], release);
      break;
    }

    case 'ambient_drone': {
      // 氛围长音：1.2 s 极缓起音、几乎不变的音墙
      const release = 2.4;
      const tailEnd = t + dur + release + 0.2;
      const attack = Math.min(1.2, 0.5 + dur * 0.12);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0.5;
      lp.frequency.value = Math.min(1800, freq * (2.2 + vel));

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.2, t + attack);
      env.gain.setTargetAtTime(vel * 0.16, t + attack, 1.2);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);
      lp.connect(env);

      const nodes: OscillatorNode[] = [];
      [-14, -5, 4, 13].forEach((cents, i) => {
        const o = ctx.createOscillator();
        o.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        const g = ctx.createGain();
        g.gain.value = 0.3;
        o.connect(g);
        g.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const air = ctx.createBufferSource();
      air.buffer = getNoiseBuffer(ctx);
      air.loop = true;
      const abp = ctx.createBiquadFilter();
      abp.type = 'bandpass';
      abp.frequency.value = Math.min(3000, freq * 4);
      abp.Q.value = 0.6;
      const ag = ctx.createGain();
      ag.gain.value = 0.025;
      air.connect(abp);
      abp.connect(ag);
      ag.connect(env);
      air.start(t);
      air.stop(tailEnd);

      registerStop(env.gain, [...nodes, air], release);
      break;
    }

    case 'dark_pad': {
      // 暗色铺底：极低低通 + 噪音层，低频厚、高频空
      const release = 1.6;
      const tailEnd = t + dur + release + 0.15;
      const attack = Math.min(0.85, 0.28 + dur * 0.16);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(Math.min(420, freq * 1.4), t);
      lp.frequency.linearRampToValueAtTime(Math.min(1500, freq * (2.4 + vel * 1.6)), t + attack + 0.3);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.26, t + attack);
      env.gain.setTargetAtTime(vel * 0.19, t + attack, 0.7);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);
      lp.connect(env);

      const nodes: OscillatorNode[] = [];
      [-16, -8, 0, 9].forEach((cents) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const rumble = ctx.createBufferSource();
      rumble.buffer = getNoiseBuffer(ctx);
      rumble.loop = true;
      const rlp = ctx.createBiquadFilter();
      rlp.type = 'lowpass';
      rlp.frequency.value = 600;
      const rg = ctx.createGain();
      rg.gain.value = 0.08;
      rumble.connect(rlp);
      rlp.connect(rg);
      rg.connect(env);
      rumble.start(t);
      rumble.stop(tailEnd);

      registerStop(env.gain, [...nodes, rumble], release);
      break;
    }

    case 'sub_drone': {
      // 次低频：纯正弦 + 30% 二次谐波，让低频在小音箱上也听得见
      const release = 1.1;
      const tailEnd = t + dur + release + 0.1;
      const attack = Math.min(0.4, 0.06 + dur * 0.1);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.5, t + attack);
      env.gain.setTargetAtTime(vel * 0.42, t + attack, 0.6);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * 2, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.3;

      o1.connect(env);
      o2.connect(g2);
      g2.connect(env);
      o1.start(t);
      o2.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      registerStop(env.gain, [o1, o2], release);
      break;
    }

    case 'jinghu': {
      // 戏曲京胡：高穿透竹筒蛇皮高音擦弦 + 浓烈戏曲滑音与哭腔大颤音
      const attack = 0.068;
      const release = 0.26;
      const tailEnd = t + dur + release + 0.16;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq * 0.945, t);
      osc1.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.085, dur * 0.35));

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq * 1.89, t);
      osc2.frequency.exponentialRampToValueAtTime(freq * 2, t + Math.min(0.085, dur * 0.35));
      osc2.detune.setValueAtTime(4, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = 6.35;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(36, t + Math.min(0.28, dur * 0.42 + 0.09));
      vib.connect(vibG);
      vibG.connect(osc1.detune);
      vibG.connect(osc2.detune);

      const mix = ctx.createGain();
      const g2 = ctx.createGain();
      g2.gain.value = 0.32;
      osc1.connect(mix);
      osc2.connect(g2);
      g2.connect(mix);

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(1.4);

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 280;

      const bamboo1 = ctx.createBiquadFilter();
      bamboo1.type = 'peaking';
      bamboo1.frequency.value = 1950;
      bamboo1.Q.value = 3.5;
      bamboo1.gain.value = 11;

      const bamboo2 = ctx.createBiquadFilter();
      bamboo2.type = 'peaking';
      bamboo2.frequency.value = 3250;
      bamboo2.Q.value = 3.0;
      bamboo2.gain.value = 7.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 6200;
      lp.Q.value = 1.1;

      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      bow.loop = true;
      const bowBp = ctx.createBiquadFilter();
      bowBp.type = 'bandpass';
      bowBp.frequency.value = 3300;
      bowBp.Q.value = 2.1;
      const bowGain = ctx.createGain();
      bowGain.gain.value = 0.06;
      bow.connect(bowBp);
      bowBp.connect(bowGain);
      bowGain.connect(lp);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + Math.min(attack, dur * 0.45));
      env.gain.setValueAtTime(vel * 0.31, t + Math.max(0.02, dur - 0.04));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(drive);
      drive.connect(hp);
      hp.connect(bamboo1);
      bamboo1.connect(bamboo2);
      bamboo2.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      vib.start(t);
      bow.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      vib.stop(tailEnd);
      bow.stop(tailEnd);
      registerStop(env.gain, [osc1, osc2, vib, bow], release);
      break;
    }

    case 'war_horn': {
      // 远古战角：深沉苍凉低音号角 + 远山风啸泛音 + 缓慢压迫起音
      const attack = Math.min(0.42, dur * 0.38 + 0.08);
      const release = 0.72;
      const tailEnd = t + dur + release + 0.2;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(Math.max(160, freq * 1.4), t);
      lp.frequency.exponentialRampToValueAtTime(Math.min(1850, freq * (4.4 + vel * 2.8)), t + attack + 0.15);
      lp.frequency.exponentialRampToValueAtTime(Math.max(240, freq * 2.8), t + dur);

      const form1 = ctx.createBiquadFilter();
      form1.type = 'peaking';
      form1.frequency.value = 320;
      form1.Q.value = 1.8;
      form1.gain.value = 6.5;

      const form2 = ctx.createBiquadFilter();
      form2.type = 'peaking';
      form2.frequency.value = 880;
      form2.Q.value = 2.0;
      form2.gain.value = 5.0;

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(1.6);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + attack);
      env.gain.setTargetAtTime(vel * 0.36, t + attack, 0.5);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);

      lp.connect(drive);
      drive.connect(form1);
      form1.connect(form2);
      form2.connect(env);
      env.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      [-11, 0, 12].forEach((cents) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq * 0.985, t);
        o.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.18, dur * 0.3));
        o.detune.setValueAtTime(cents, t);
        o.connect(lp);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const sub = ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(freq * 0.5, t);
      const sg = ctx.createGain();
      sg.gain.value = 0.46;
      sub.connect(sg);
      sg.connect(lp);
      sub.start(t);
      sub.stop(tailEnd);
      nodes.push(sub);

      const wind = ctx.createBufferSource();
      wind.buffer = getNoiseBuffer(ctx);
      wind.loop = true;
      const wbp = ctx.createBiquadFilter();
      wbp.type = 'bandpass';
      wbp.frequency.value = 620;
      wbp.Q.value = 1.4;
      const wg = ctx.createGain();
      wg.gain.value = 0.085;
      wind.connect(wbp);
      wbp.connect(wg);
      wg.connect(env);
      wind.start(t);
      wind.stop(tailEnd);
      nodes.push(wind);

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'cinematic_braam': {
      // 电影史诗铜管重击 Braam：暖厚低音铜管饱和咆哮 + 震胸亚低频冲击（绝不刺耳）
      const attack = 0.065;
      const release = 0.92;
      const tailEnd = t + dur + release + 0.3;

      const mix = ctx.createGain();
      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(2.2);
      drive.oversample = '2x';

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.4;
      const peakCut = Math.min(1650, freq * (6.2 + vel * 3.8) + 340);
      lp.frequency.setValueAtTime(Math.max(140, freq * 1.4), t);
      lp.frequency.exponentialRampToValueAtTime(peakCut, t + 0.09);
      lp.frequency.exponentialRampToValueAtTime(Math.max(190, freq * 2.4), t + Math.min(dur, 1.1));

      const punch = ctx.createBiquadFilter();
      punch.type = 'peaking';
      punch.frequency.value = 260;
      punch.Q.value = 1.2;
      punch.gain.value = 5.0;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + attack);
      env.gain.setTargetAtTime(vel * 0.34, t + attack + 0.1, 0.55);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);

      mix.connect(drive);
      drive.connect(lp);
      lp.connect(punch);
      punch.connect(env);
      env.connect(trackOut);

      const brassWave = getCinemaBrassWave(ctx);
      const nodes: AudioScheduledSourceNode[] = [];
      [-14, -4, 5, 14].forEach((cents) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(brassWave);
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        const og = ctx.createGain();
        og.gain.value = 0.3;
        o.connect(og);
        og.connect(mix);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const subSaw = ctx.createOscillator();
      subSaw.setPeriodicWave(brassWave);
      subSaw.frequency.setValueAtTime(Math.max(27.5, freq * 0.5), t);
      const subSawG = ctx.createGain();
      subSawG.gain.value = 0.4;
      subSaw.connect(subSawG);
      subSawG.connect(mix);
      subSaw.start(t);
      subSaw.stop(tailEnd);
      nodes.push(subSaw);

      const subSine = ctx.createOscillator();
      subSine.type = 'sine';
      subSine.frequency.setValueAtTime(freq >= 55 ? freq * 0.5 : freq, t);
      const subSineG = ctx.createGain();
      subSineG.gain.value = 0.62;
      subSine.connect(subSineG);
      subSineG.connect(env);
      subSine.start(t);
      subSine.stop(tailEnd);
      nodes.push(subSine);

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'epic_choir': {
      // 暗黑史诗战歌大合唱：温润人声声带波形 + 宏大 O-Ah 胸腔共振峰（告别电子锯齿感）
      const attack = Math.min(0.32, dur * 0.35 + 0.08);
      const release = 0.95;
      const tailEnd = t + dur + release + 0.25;

      const srcBus = ctx.createGain();
      const formantDefs: [number, number, number][] = [
        [460, 2.8, 0.62],
        [980, 3.2, 0.38],
        [2250, 3.6, 0.14],
      ];

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2100;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.34, t + attack);
      env.gain.setTargetAtTime(vel * 0.28, t + attack + 0.12, 0.6);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);
      lp.connect(env);
      env.connect(trackOut);

      formantDefs.forEach(([hz, q, gain]) => {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = hz;
        bp.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = gain;
        srcBus.connect(bp);
        bp.connect(g);
        g.connect(lp);
      });

      const bodyLp = ctx.createBiquadFilter();
      bodyLp.type = 'lowpass';
      bodyLp.frequency.value = 720;
      const bodyG = ctx.createGain();
      bodyG.gain.value = 0.32;
      srcBus.connect(bodyLp);
      bodyLp.connect(bodyG);
      bodyG.connect(lp);

      const vocalWave = getCinematicVocalWave(ctx);
      const nodes: AudioScheduledSourceNode[] = [];
      [
        { mult: 1, cents: -13, amp: 0.24, vibHz: 4.5 },
        { mult: 1, cents: -4, amp: 0.26, vibHz: 5.1 },
        { mult: 1, cents: 5, amp: 0.26, vibHz: 4.8 },
        { mult: 1, cents: 14, amp: 0.24, vibHz: 5.5 },
        { mult: 0.5, cents: -5, amp: 0.2, vibHz: 4.3 },
      ].forEach(({ mult, cents, amp, vibHz }) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(vocalWave);
        o.frequency.setValueAtTime(freq * mult, t);
        o.detune.setValueAtTime(cents, t);
        const vib = ctx.createOscillator();
        vib.frequency.value = vibHz;
        const vg = ctx.createGain();
        vg.gain.value = 10;
        vib.connect(vg);
        vg.connect(o.detune);
        const og = ctx.createGain();
        og.gain.value = amp;
        o.connect(og);
        og.connect(srcBus);
        o.start(t);
        vib.start(t);
        o.stop(tailEnd);
        vib.stop(tailEnd);
        nodes.push(o, vib);
      });

      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      breath.loop = true;
      const bbp = ctx.createBiquadFilter();
      bbp.type = 'bandpass';
      bbp.frequency.value = 1450;
      bbp.Q.value = 1.1;
      const bg = ctx.createGain();
      bg.gain.value = 0.032;
      breath.connect(bbp);
      bbp.connect(bg);
      bg.connect(env);
      breath.start(t);
      breath.stop(tailEnd);
      nodes.push(breath);

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'hybrid_epic_bass': {
      // 史诗工业重低音脉冲：紧凑饱和锯齿方波 + 亚低音锁定
      const release = 0.2;
      const tailEnd = t + dur + release + 0.1;

      const mix = ctx.createGain();
      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(2.4);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2.4;
      lp.frequency.setValueAtTime(Math.min(3200, freq * (9 + vel * 6)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(190, freq * 2.8), t + Math.min(0.14, dur * 0.75));

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.48, t + 0.01);
      env.gain.exponentialRampToValueAtTime(vel * 0.34, t + Math.min(0.16, dur * 0.65));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(drive);
      drive.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(freq, t);
      o1.detune.setValueAtTime(-7, t);

      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.setValueAtTime(freq, t);
      o2.detune.setValueAtTime(7, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.55;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq >= 65 ? freq * 0.5 : freq, t);
      const sg = ctx.createGain();
      sg.gain.value = 0.58;

      o1.connect(mix);
      o2.connect(g2);
      g2.connect(mix);
      sub.connect(sg);
      sg.connect(env);

      o1.start(t);
      o2.start(t);
      sub.start(t);
      o1.stop(tailEnd);
      o2.stop(tailEnd);
      sub.stop(tailEnd);
      registerStop(env.gain, [o1, o2, sub], release);
      break;
    }

    case 'kamancheh': {
      // 中东卡曼查与战地哀嚎独奏：丝滑真挚人声+弓弦共鸣（克制细腻起音滑奏、空灵凄美）
      const attack = Math.min(0.18, dur * 0.32 + 0.05);
      const release = 0.62;
      const tailEnd = t + dur + release + 0.25;

      const osc1 = ctx.createOscillator();
      osc1.setPeriodicWave(getCinematicVocalWave(ctx));
      osc1.frequency.setValueAtTime(freq * 0.982, t);
      osc1.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.11, dur * 0.28));

      const osc2 = ctx.createOscillator();
      osc2.setPeriodicWave(getWarmStringsWave(ctx));
      osc2.frequency.setValueAtTime(freq * 0.982, t);
      osc2.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.11, dur * 0.28));
      osc2.detune.setValueAtTime(3.5, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.3;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(22, t + Math.min(0.38, dur * 0.48 + 0.12));
      vib.connect(vibG);
      vibG.connect(osc1.detune);
      vibG.connect(osc2.detune);

      const mix = ctx.createGain();
      const g2 = ctx.createGain();
      g2.gain.value = 0.62;
      osc1.connect(mix);
      osc2.connect(g2);
      g2.connect(mix);

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 260;

      const formant1 = ctx.createBiquadFilter();
      formant1.type = 'peaking';
      formant1.frequency.value = 880;
      formant1.Q.value = 2.2;
      formant1.gain.value = 7.0;

      const formant2 = ctx.createBiquadFilter();
      formant2.type = 'peaking';
      formant2.frequency.value = 1850;
      formant2.Q.value = 2.4;
      formant2.gain.value = 5.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;
      lp.Q.value = 0.75;

      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      breath.loop = true;
      const bbp = ctx.createBiquadFilter();
      bbp.type = 'bandpass';
      bbp.frequency.value = 2100;
      bbp.Q.value = 1.4;
      const bg = ctx.createGain();
      bg.gain.value = 0.052;
      breath.connect(bbp);
      bbp.connect(bg);
      bg.connect(lp);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.44, t + attack);
      env.gain.setTargetAtTime(vel * 0.36, t + attack, 0.42);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);

      mix.connect(hp);
      hp.connect(formant1);
      formant1.connect(formant2);
      formant2.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      vib.start(t);
      breath.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      vib.stop(tailEnd);
      breath.stop(tailEnd);
      registerStop(env.gain, [osc1, osc2, vib, breath], release);
      break;
    }

    case 'mizmar': {
      // 中东战地双簧管 / 杜杜克长鸣：苍凉沙哑双簧片穿透力 + 悠长荒漠气颤
      const attack = Math.min(0.18, dur * 0.28 + 0.04);
      const release = 0.52;
      const tailEnd = t + dur + release + 0.24;

      const osc = ctx.createOscillator();
      osc.setPeriodicWave(getOboeWave(ctx));
      osc.frequency.setValueAtTime(freq * 0.975, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.14, dur * 0.3));

      const rasp = ctx.createOscillator();
      rasp.type = 'sawtooth';
      rasp.frequency.setValueAtTime(freq * 0.975, t);
      rasp.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.14, dur * 0.3));
      rasp.detune.setValueAtTime(5, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = 5.4;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(26, t + Math.min(0.45, dur * 0.4 + 0.14));
      vib.connect(vibG);
      vibG.connect(osc.detune);
      vibG.connect(rasp.detune);

      const mix = ctx.createGain();
      const rg = ctx.createGain();
      rg.gain.value = 0.44;
      osc.connect(mix);
      rasp.connect(rg);
      rg.connect(mix);

      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(1.15);

      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = 1080;
      f1.Q.value = 2.8;
      f1.gain.value = 8.5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = 2850;
      f2.Q.value = 2.6;
      f2.gain.value = 6.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3550;
      lp.Q.value = 0.9;

      const air = ctx.createBufferSource();
      air.buffer = getNoiseBuffer(ctx);
      air.loop = true;
      const abp = ctx.createBiquadFilter();
      abp.type = 'bandpass';
      abp.frequency.value = 2050;
      abp.Q.value = 1.4;
      const ag = ctx.createGain();
      ag.gain.value = 0.055;
      air.connect(abp);
      abp.connect(ag);
      ag.connect(lp);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.36, t + attack);
      env.gain.setTargetAtTime(vel * 0.32, t + attack, 0.48);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.0);

      mix.connect(drive);
      drive.connect(f1);
      f1.connect(f2);
      f2.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      osc.start(t);
      rasp.start(t);
      vib.start(t);
      air.start(t);
      osc.stop(tailEnd);
      rasp.stop(tailEnd);
      vib.stop(tailEnd);
      air.stop(tailEnd);
      registerStop(env.gain, [osc, rasp, vib, air], release);
      break;
    }

    case 'electric_cello': {
      // 电影级暖管过载电大提琴：丰满木箱低中频 + 驯服箱体低通（厚重有侵略性但绝不尖刺）
      const attack = Math.min(0.11, dur * 0.25 + 0.025);
      const release = 0.36;
      const tailEnd = t + dur + release + 0.18;

      const mix = ctx.createGain();
      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(1.85);
      drive.oversample = '2x';

      const body = ctx.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = 210;
      body.Q.value = 1.3;
      body.gain.value = 6.5;

      const bite = ctx.createBiquadFilter();
      bite.type = 'peaking';
      bite.frequency.value = 920;
      bite.Q.value = 1.5;
      bite.gain.value = 3.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.0;
      lp.frequency.setValueAtTime(Math.min(2200, freq * 4.8 + 420), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(320, freq * 2.5), t + Math.min(0.38, dur * 0.72));

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.42, t + attack);
      env.gain.setValueAtTime(vel * 0.36, t + Math.max(0.02, dur - 0.03));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.1);

      mix.connect(drive);
      drive.connect(body);
      body.connect(bite);
      bite.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      const wave = getWarmStringsWave(ctx);
      const nodes: AudioScheduledSourceNode[] = [];
      [-5, 6].forEach((cents) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(wave);
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        const og = ctx.createGain();
        og.gain.value = 0.52;
        o.connect(og);
        og.connect(mix);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const sub = ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(Math.max(36, freq * 0.5), t);
      const sg = ctx.createGain();
      sg.gain.value = 0.46;
      sub.connect(sg);
      sg.connect(mix);
      sub.start(t);
      sub.stop(tailEnd);
      nodes.push(sub);

      const vib = ctx.createOscillator();
      vib.frequency.value = 4.6;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(11, t + Math.min(0.32, dur * 0.5 + 0.08));
      vib.connect(vibG);
      vibG.connect((nodes[0] as OscillatorNode).detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodes.push(vib);

      const rosin = ctx.createBufferSource();
      rosin.buffer = getNoiseBuffer(ctx);
      rosin.loop = true;
      const rbp = ctx.createBiquadFilter();
      rbp.type = 'bandpass';
      rbp.frequency.value = 1150;
      rbp.Q.value = 1.5;
      const rg = ctx.createGain();
      rg.gain.value = 0.035;
      rosin.connect(rbp);
      rbp.connect(rg);
      rg.connect(lp);
      rosin.start(t);
      rosin.stop(tailEnd);
      nodes.push(rosin);

      registerStop(env.gain, nodes, release);
      break;
    }

    case 'tactical_pulse_synth': {
      // 战术工业脉冲合成器：冷峻现代军事电子脉动 + 高共振紧致滤波包络
      const release = Math.min(0.32, 0.14 + dur * 0.12);
      const tailEnd = t + dur + release + 0.1;

      const mix = ctx.createGain();
      const drive = ctx.createWaveShaper();
      drive.curve = getSoftDriveCurve(1.7);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3.2;
      lp.frequency.setValueAtTime(Math.min(3800, freq * (7.5 + vel * 6)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(160, freq * 1.9), t + Math.min(0.16, dur * 0.72));

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.38, t + 0.008);
      env.gain.exponentialRampToValueAtTime(vel * 0.24, t + Math.min(0.18, dur * 0.7));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(drive);
      drive.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      [-9, 9].forEach((cents) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(cents, t);
        const og = ctx.createGain();
        og.gain.value = 0.42;
        o.connect(og);
        og.connect(mix);
        o.start(t);
        o.stop(tailEnd);
        nodes.push(o);
      });

      const pulse = ctx.createOscillator();
      pulse.setPeriodicWave(getPulse25Wave(ctx));
      pulse.frequency.setValueAtTime(freq, t);
      const pg = ctx.createGain();
      pg.gain.value = 0.44;
      pulse.connect(pg);
      pg.connect(mix);
      pulse.start(t);
      pulse.stop(tailEnd);
      nodes.push(pulse);

      registerStop(env.gain, nodes, release);
      break;
    }
  }

  return {
    stop: (releaseTime?: number) => {
      const r = releaseTime ?? ctx.currentTime;
      stopCallbacks.forEach((cb) => cb(r));
    },
  };
}

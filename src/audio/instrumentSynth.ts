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
  harpsichord: 0.24,
  pipe_organ: 0.52,
  violin: 0.36,
  cello: 0.32,
  string_ensemble: 0.44,
  flute: 0.34,
  clarinet: 0.28,
  oboe: 0.32,
  trumpet: 0.3,
  french_horn: 0.38,
  harp: 0.38,
  marimba: 0.22,
  vibraphone: 0.38,
  music_box: 0.42,
  timpani: 0.34,
  electric_piano: 0.24,
  acoustic_guitar: 0.22,
  nylon_guitar: 0.26,
  electric_guitar: 0.2,
  overdrive_guitar: 0.22,
  ukulele: 0.2,
  electric_bass: 0.06,
  upright_bass: 0.12,
  alto_sax: 0.3,
  hammond_organ: 0.24,
  accordion: 0.26,
  drum_kit: 0.14,
  guzheng: 0.36,
  guqin: 0.38,
  pipa: 0.24,
  yangqin: 0.3,
  dizi: 0.35,
  xiao: 0.44,
  suona: 0.28,
  sheng: 0.34,
  erhu: 0.36,
  matouqin: 0.38,
  bianzhong: 0.46,
  tanggu: 0.26,
  kalimba: 0.36,
  handpan: 0.46,
  synth_lead: 0.22,
  synth_supersaw: 0.22,
  synth_pluck: 0.28,
  synth_pad: 0.44,
  synth_warm_pad: 0.5,
  choir_pad: 0.56,
  synth_fm_bell: 0.42,
  synth_sub_bass: 0.05,
  synth_acid_bass: 0.12,
  chiptune_lead: 0.14,
  drum_808: 0.12,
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

  // Subtle stereo width for keyboard instruments based on pitch
  const effectivePan =
    instrument === 'grand_piano' || instrument === 'harpsichord' || instrument === 'marimba'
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

  // Percussion drum kits (Acoustic, Tanggu, TR-808)
  if (instrument === 'drum_kit' || instrument === 'tanggu' || instrument === 'drum_808') {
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
    case 'grand_piano': {
      // Multi-partial acoustic piano: unison detuned strings + bright harmonic + soundboard + felt hammer transient
      const release = 0.48;
      const tailEnd = t + Math.min(3.4, dur + release);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const peakCutoff = Math.min(11800, freq * (3.6 + vel * 7.2));
      filter.frequency.setValueAtTime(peakCutoff, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 2.05), t + Math.min(1.8, dur + 0.45));
      filter.Q.value = 0.7;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.54, t + 0.006);
      env.gain.exponentialRampToValueAtTime(vel * 0.26, t + Math.min(0.48, dur * 0.7 + 0.14));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.16);

      filter.connect(env);
      env.connect(trackOut);

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq * 1.0014, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.24;

      const osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * 2.0022, t);
      const g3 = ctx.createGain();
      g3.gain.value = 0.22;

      const osc4 = ctx.createOscillator();
      osc4.type = 'sine';
      osc4.frequency.setValueAtTime(freq * 3.005, t);
      const g4 = ctx.createGain();
      g4.gain.setValueAtTime(0.11 * vel, t);
      g4.gain.exponentialRampToValueAtTime(0.005, t + 0.35);

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      osc3.connect(g3);
      g3.connect(filter);
      osc4.connect(g4);
      g4.connect(filter);

      // Felt hammer noise thump
      const hammer = ctx.createBufferSource();
      hammer.buffer = getNoiseBuffer(ctx);
      const hBp = ctx.createBiquadFilter();
      hBp.type = 'bandpass';
      hBp.frequency.value = Math.min(4500, freq * 3.5);
      hBp.Q.value = 1.4;
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(vel * 0.14, t);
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

    case 'electric_piano': {
      const release = 0.35;
      const tailEnd = t + Math.min(2.8, dur + release);

      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 7, t);
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * 1.45 * vel, t);
      modGain.gain.exponentialRampToValueAtTime(0.5, t + 0.16);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      const warmth = ctx.createOscillator();
      warmth.type = 'triangle';
      warmth.frequency.setValueAtTime(freq * 2, t);
      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.16 * vel, t);
      wGain.gain.exponentialRampToValueAtTime(0.01, t + 0.35);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.52, t + 0.009);
      env.gain.exponentialRampToValueAtTime(vel * 0.26, t + Math.min(0.6, dur + 0.1));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.12);

      const tremGain = ctx.createGain();
      tremGain.gain.value = 0.92;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.2;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.08;
      lfo.connect(lfoDepth);
      lfoDepth.connect(tremGain.gain);

      carrier.connect(env);
      warmth.connect(wGain);
      wGain.connect(env);
      env.connect(tremGain);
      tremGain.connect(trackOut);

      carrier.start(t);
      mod.start(t);
      warmth.start(t);
      lfo.start(t);
      carrier.stop(tailEnd);
      mod.stop(tailEnd);
      warmth.stop(tailEnd);
      lfo.stop(tailEnd);
      registerStop(env.gain, [carrier, mod, warmth, lfo], release);
      break;
    }

    // ===== Physically Modeled Plucked & Struck Strings (Karplus-Strong Family) =====
    case 'acoustic_guitar':
    case 'nylon_guitar':
    case 'electric_guitar':
    case 'overdrive_guitar':
    case 'ukulele':
    case 'harp':
    case 'harpsichord':
    case 'guzheng':
    case 'guqin':
    case 'pipa':
    case 'yangqin': {
      const isGuzheng = instrument === 'guzheng';
      const isGuqin = instrument === 'guqin';
      const isPipa = instrument === 'pipa';
      const isYangqin = instrument === 'yangqin';
      const isElectric = instrument === 'electric_guitar';
      const isOverdrive = instrument === 'overdrive_guitar';
      const isNylon = instrument === 'nylon_guitar';
      const isUkulele = instrument === 'ukulele';
      const isHarp = instrument === 'harp';
      const isHarpsichord = instrument === 'harpsichord';

      const pluckDur = isPipa || isUkulele
        ? Math.min(1.45, dur + 0.55)
        : isGuzheng || isHarp || isGuqin
          ? Math.min(3.5, dur + 1.6)
          : isOverdrive
            ? Math.min(3.2, dur + 1.2)
            : Math.min(2.4, dur + 0.85);

      const brightness = isHarpsichord
        ? 0.94
        : isYangqin
          ? 0.91
          : isOverdrive
            ? 0.9
            : isElectric
              ? 0.85
              : isGuzheng
                ? 0.84
                : isPipa
                  ? 0.78
                  : isUkulele
                    ? 0.76
                    : isHarp
                      ? 0.62
                      : isNylon
                        ? 0.52
                        : isGuqin
                          ? 0.46
                          : 0.72;

      const decay = isPipa || isUkulele
        ? 0.9915
        : isHarpsichord
          ? 0.9942
          : isYangqin
            ? 0.9952
            : isGuzheng || isHarp || isGuqin
              ? 0.9978
              : isOverdrive
                ? 0.9976
                : isElectric
                  ? 0.9965
                  : isNylon
                    ? 0.995
                    : 0.9958;

      const pickPosition = isHarpsichord
        ? 0.09
        : isYangqin
          ? 0.12
          : isPipa
            ? 0.14
            : isGuzheng
              ? 0.21
              : isElectric || isOverdrive
                ? 0.24
                : isUkulele
                  ? 0.28
                  : isGuqin
                    ? 0.38
                    : isNylon
                      ? 0.36
                      : isHarp
                        ? 0.42
                        : 0.3;

      const attackCrispness = isHarpsichord || isYangqin
        ? 0.96
        : isPipa
          ? 0.95
          : isOverdrive
            ? 0.88
            : isGuzheng
              ? 0.86
              : isUkulele
                ? 0.72
                : isNylon
                  ? 0.45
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

      // Guzheng gentle 吟揉 shimmer on longer notes
      if (isGuzheng && dur >= 0.45) {
        const vib = ctx.createOscillator();
        vib.frequency.value = 5.4;
        const vibGain = ctx.createGain();
        vibGain.gain.setValueAtTime(0, t);
        vibGain.gain.linearRampToValueAtTime(14, t + 0.25);
        vib.connect(vibGain);
        vibGain.connect(src.detune);
        vib.start(t);
        vib.stop(t + pluckDur);
      }

      // Guqin subtle meditative 吟猱 slide + slow vibrato
      if (isGuqin) {
        src.detune.setValueAtTime(-32, t);
        src.detune.exponentialRampToValueAtTime(0.1, t + 0.11);
        if (dur >= 0.4) {
          const vib = ctx.createOscillator();
          vib.frequency.value = 3.8;
          const vibGain = ctx.createGain();
          vibGain.gain.setValueAtTime(0, t + 0.14);
          vibGain.gain.linearRampToValueAtTime(11, t + 0.45);
          vib.connect(vibGain);
          vibGain.connect(src.detune);
          vib.start(t);
          vib.stop(t + pluckDur);
        }
      }

      let chain: AudioNode = src;

      if (isOverdrive) {
        const preGain = ctx.createGain();
        preGain.gain.value = 3.6;
        const shaper = ctx.createWaveShaper();
        shaper.curve = getSoftDriveCurve(26);
        shaper.oversample = '2x';
        const bodyPeak = ctx.createBiquadFilter();
        bodyPeak.type = 'peaking';
        bodyPeak.frequency.value = 240;
        bodyPeak.Q.value = 1.2;
        bodyPeak.gain.value = 3.5;
        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 1850;
        presence.Q.value = 1.6;
        presence.gain.value = 5.5;
        const cabLp = ctx.createBiquadFilter();
        cabLp.type = 'lowpass';
        cabLp.frequency.value = 3250;
        cabLp.Q.value = 1.1;

        chain.connect(preGain);
        preGain.connect(shaper);
        shaper.connect(bodyPeak);
        bodyPeak.connect(presence);
        presence.connect(cabLp);
        chain = cabLp;
      } else if (isElectric) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = getSoftDriveCurve(6);
        const cab = ctx.createBiquadFilter();
        cab.type = 'lowpass';
        cab.frequency.value = 3800;
        const mid = ctx.createBiquadFilter();
        mid.type = 'peaking';
        mid.frequency.value = 1150;
        mid.gain.value = 4.5;
        chain.connect(shaper);
        shaper.connect(mid);
        mid.connect(cab);
        chain = cab;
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
      } else if (isYangqin) {
        // Bamboo hammer crisp treble shimmer + metallic box resonance
        const res = ctx.createBiquadFilter();
        res.type = 'peaking';
        res.frequency.value = 2200;
        res.Q.value = 2.0;
        res.gain.value = 5.5;
        const air = ctx.createBiquadFilter();
        air.type = 'highshelf';
        air.frequency.value = 3600;
        air.gain.value = 4.5;
        chain.connect(res);
        res.connect(air);
        chain = air;

        const click = ctx.createBufferSource();
        click.buffer = getNoiseBuffer(ctx);
        const cBp = ctx.createBiquadFilter();
        cBp.type = 'bandpass';
        cBp.frequency.value = 4200;
        cBp.Q.value = 3.0;
        const cGain = ctx.createGain();
        cGain.gain.setValueAtTime(vel * 0.22, t);
        cGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
        click.connect(cBp);
        cBp.connect(cGain);
        cGain.connect(trackOut);
        click.start(t);
        click.stop(t + 0.016);
      } else if (isGuzheng) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = 820;
        body.Q.value = 1.6;
        body.gain.value = 4.0;
        const shine = ctx.createBiquadFilter();
        shine.type = 'highshelf';
        shine.frequency.value = 3000;
        shine.gain.value = 3.5;
        chain.connect(body);
        body.connect(shine);
        chain = shine;
      } else if (isGuqin) {
        // Deep hollow wooden 槽腹 chamber resonance
        const chamber = ctx.createBiquadFilter();
        chamber.type = 'peaking';
        chamber.frequency.value = 310;
        chamber.Q.value = 2.2;
        chamber.gain.value = 6.0;
        const warmLp = ctx.createBiquadFilter();
        warmLp.type = 'lowpass';
        warmLp.frequency.value = 2600;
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
      } else if (isNylon) {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = 195;
        body.Q.value = 1.6;
        body.gain.value = 5.2;
        const softLp = ctx.createBiquadFilter();
        softLp.type = 'lowpass';
        softLp.frequency.value = 3100;
        chain.connect(body);
        body.connect(softLp);
        chain = softLp;
      } else if (instrument === 'acoustic_guitar') {
        const body = ctx.createBiquadFilter();
        body.type = 'peaking';
        body.frequency.value = 210;
        body.Q.value = 1.5;
        body.gain.value = 4.2;
        chain.connect(body);
        chain = body;
      }

      const env = ctx.createGain();
      const gainScale = isOverdrive
        ? 0.28
        : isElectric
          ? 0.44
          : isHarpsichord
            ? 0.48
            : isPipa || isYangqin
              ? 0.6
              : 0.68;
      env.gain.setValueAtTime(vel * gainScale, t);
      const releaseStart = t + Math.max(dur, isPipa || isUkulele ? 0.18 : 0.45);
      env.gain.setTargetAtTime(0.0001, releaseStart, isHarp || isGuzheng || isGuqin ? 0.36 : 0.18);

      chain.connect(env);
      env.connect(trackOut);

      src.start(t);
      src.stop(t + pluckDur + 0.05);
      registerStop(env.gain, [src], isHarp || isGuzheng || isGuqin ? 0.45 : 0.18);
      break;
    }

    case 'electric_bass':
    case 'upright_bass': {
      const isUpright = instrument === 'upright_bass';
      const release = isUpright ? 0.24 : 0.16;
      const tailEnd = t + dur + release + 0.1;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);

      const over = ctx.createOscillator();
      over.type = isUpright ? 'triangle' : 'sawtooth';
      over.frequency.setValueAtTime(freq, t);
      const overGain = ctx.createGain();
      overGain.gain.value = isUpright ? 0.48 : 0.42;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(isUpright ? 1500 : 2600, freq * (isUpright ? 3.5 + vel * 3.5 : 4.5 + vel * 5)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(150, freq * (isUpright ? 1.8 : 2.2)), t + (isUpright ? 0.18 : 0.14));
      lp.Q.value = isUpright ? 1.8 : 1.4;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isUpright ? 0.78 : 0.72), t + (isUpright ? 0.014 : 0.008));
      env.gain.exponentialRampToValueAtTime(vel * (isUpright ? 0.28 : 0.46), t + Math.min(0.45, dur + 0.08));
      env.gain.setTargetAtTime(0.0001, t + dur, isUpright ? 0.09 : 0.06);

      sub.connect(lp);
      over.connect(overGain);
      overGain.connect(lp);

      if (isUpright) {
        const wood = ctx.createBiquadFilter();
        wood.type = 'peaking';
        wood.frequency.value = 145;
        wood.Q.value = 1.6;
        wood.gain.value = 5.0;
        lp.connect(wood);
        wood.connect(env);

        // Acoustic finger pluck thump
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
      registerStop(env.gain, [sub, over], release);
      break;
    }

    case 'violin':
    case 'cello':
    case 'erhu':
    case 'matouqin': {
      const isCello = instrument === 'cello';
      const isErhu = instrument === 'erhu';
      const isMatouqin = instrument === 'matouqin';
      const attack = isErhu ? 0.085 : isMatouqin ? 0.13 : isCello ? 0.12 : 0.095;
      const release = isCello || isMatouqin ? 0.3 : 0.22;
      const tailEnd = t + dur + release + 0.16;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = isErhu || isMatouqin ? 'triangle' : 'sawtooth';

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
        osc2.frequency.setValueAtTime(freq * (isCello ? 0.9985 : 1.0022), t);
      }

      const vib = ctx.createOscillator();
      vib.frequency.value = isErhu ? 5.8 : isMatouqin ? 5.0 : isCello ? 4.7 : 5.5;
      const vibDepth = ctx.createGain();
      vibDepth.gain.setValueAtTime(0, t);
      vibDepth.gain.linearRampToValueAtTime(
        isMatouqin ? 30 : isErhu ? 26 : isCello ? 12 : 16,
        t + Math.min(0.32, dur * 0.5 + 0.12)
      );
      vib.connect(vibDepth);
      vibDepth.connect(osc1.detune);
      vibDepth.connect(osc2.detune);

      const mix = ctx.createGain();
      const g2 = ctx.createGain();
      g2.gain.value = isErhu ? 0.34 : isMatouqin ? 0.52 : 0.45;
      osc1.connect(mix);
      osc2.connect(g2);
      g2.connect(mix);

      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = isErhu ? 1280 : isMatouqin ? 360 : isCello ? 210 : 440;
      f1.Q.value = isErhu ? 3.2 : isMatouqin ? 2.4 : 1.5;
      f1.gain.value = isErhu ? 10 : isMatouqin ? 8 : 5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = isErhu ? 3100 : isMatouqin ? 2150 : isCello ? 1900 : 4200;
      f2.Q.value = isErhu ? 1.8 : 0.9;

      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      const bowBp = ctx.createBiquadFilter();
      bowBp.type = 'bandpass';
      bowBp.frequency.value = isCello || isMatouqin ? 1100 : 2800;
      bowBp.Q.value = 1.8;
      const bowGain = ctx.createGain();
      bowGain.gain.value = isMatouqin ? 0.065 : 0.045;
      bow.connect(bowBp);
      bowBp.connect(bowGain);
      bowGain.connect(f2);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isErhu || isMatouqin ? 0.38 : 0.34), t + Math.min(attack, dur * 0.5));
      env.gain.setValueAtTime(vel * (isErhu || isMatouqin ? 0.35 : 0.32), t + Math.max(0.02, dur - 0.03));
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
      registerStop(env.gain, [osc1, osc2, vib, bow], release);
      break;
    }

    case 'string_ensemble': {
      // Lush 4-voice wide-detuned symphonic string section
      const attack = Math.min(0.28, dur * 0.45 + 0.06);
      const release = 0.55;
      const tailEnd = t + dur + release + 0.2;

      const body = ctx.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = 410;
      body.Q.value = 1.1;
      body.gain.value = 4.2;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(4400, freq * 5.2 + 800), t);
      lp.Q.value = 0.7;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.22, t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.1);

      body.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      const detunes = [-13, -4.5, 4.5, 13];
      const oscs = detunes.map((d) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(body);
        o.start(t);
        o.stop(tailEnd);
        return o;
      });
      registerStop(env.gain, oscs, release);
      break;
    }

    case 'flute':
    case 'dizi':
    case 'xiao':
    case 'clarinet': {
      const isDizi = instrument === 'dizi';
      const isXiao = instrument === 'xiao';
      const isClarinet = instrument === 'clarinet';
      const attack = isXiao ? 0.11 : isClarinet ? 0.05 : 0.065;
      const release = isXiao ? 0.26 : 0.18;
      const tailEnd = t + dur + release + 0.14;

      const osc = ctx.createOscillator();
      if (isClarinet) {
        osc.setPeriodicWave(getClarinetWave(ctx));
      } else {
        osc.type = 'sine';
      }
      osc.frequency.setValueAtTime(freq, t);

      const nodesToStop: AudioScheduledSourceNode[] = [osc];
      const mix = ctx.createGain();
      osc.connect(mix);

      if (!isClarinet) {
        const h2 = ctx.createOscillator();
        h2.type = 'sine';
        h2.frequency.setValueAtTime(freq * (isXiao ? 3 : 2), t);
        const h2g = ctx.createGain();
        h2g.gain.value = isDizi ? 0.28 : isXiao ? 0.11 : 0.18;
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
      bBp.frequency.value = Math.min(5200, freq * (isXiao ? 2.2 : isClarinet ? 1.8 : 2.6));
      bBp.Q.value = isXiao ? 1.5 : 2.0;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(vel * (isXiao ? 0.26 : isClarinet ? 0.05 : 0.16), t);
      bGain.gain.exponentialRampToValueAtTime(vel * (isXiao ? 0.085 : 0.035), t + (isXiao ? 0.16 : 0.09));
      breath.connect(bBp);
      bBp.connect(bGain);
      bGain.connect(mix);
      breath.start(t);
      breath.stop(tailEnd);
      nodesToStop.push(breath);

      const vib = ctx.createOscillator();
      vib.frequency.value = isDizi ? 5.6 : isXiao ? 4.3 : 5.0;
      const vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(0, t);
      vibGain.gain.linearRampToValueAtTime(isClarinet ? 7 : isXiao ? 16 : 14, t + 0.25);
      vib.connect(vibGain);
      vibGain.connect(osc.detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodesToStop.push(vib);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isClarinet ? 2600 : isXiao ? 2400 : isDizi ? 6500 : 4800;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isClarinet ? 0.42 : 0.46), t + Math.min(attack, dur * 0.45));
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
    case 'alto_sax':
    case 'suona':
    case 'sheng': {
      const isSax = instrument === 'alto_sax';
      const isSuona = instrument === 'suona';
      const isSheng = instrument === 'sheng';
      const attack = isSheng ? 0.045 : isSuona ? 0.035 : isSax ? 0.06 : 0.055;
      const release = isSheng ? 0.2 : 0.18;
      const tailEnd = t + dur + release + 0.12;

      const osc = ctx.createOscillator();
      osc.setPeriodicWave(
        isSax ? getSaxWave(ctx) : isSheng ? getShengWave(ctx) : getOboeWave(ctx)
      );

      if (isSax || isSuona) {
        osc.frequency.setValueAtTime(freq * (isSuona ? 0.945 : 0.974), t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + (isSuona ? 0.055 : 0.075));
      } else {
        osc.frequency.setValueAtTime(freq, t);
      }

      const nodesToStop: AudioScheduledSourceNode[] = [osc];
      const mix = ctx.createGain();
      osc.connect(mix);

      if (isSuona) {
        // Piercing brass-bell sawtooth bite
        const bite = ctx.createOscillator();
        bite.type = 'sawtooth';
        bite.frequency.setValueAtTime(freq * 0.945, t);
        bite.frequency.exponentialRampToValueAtTime(freq, t + 0.055);
        const bg = ctx.createGain();
        bg.gain.value = 0.55;
        bite.connect(bg);
        bg.connect(mix);
        bite.start(t);
        bite.stop(tailEnd);
        nodesToStop.push(bite);
      } else if (isSheng) {
        // Subtle twin-pipe shimmer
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

      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = isSuona ? 1350 : isSax ? 620 : isSheng ? 1600 : 1120;
      f1.Q.value = isSuona ? 3.4 : isSax ? 1.8 : 2.8;
      f1.gain.value = isSuona ? 10 : isSax ? 6.5 : isSheng ? 4.5 : 8.5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'peaking';
      f2.frequency.value = isSuona ? 2650 : isSax ? 1480 : isSheng ? 3200 : 2750;
      f2.Q.value = isSuona ? 2.6 : 2.2;
      f2.gain.value = isSuona ? 8 : isSax ? 5.5 : isSheng ? 3.5 : 5.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isSuona ? 5800 : isSax ? 3200 : isSheng ? 5400 : 4200;

      const vib = ctx.createOscillator();
      vib.frequency.value = isSuona ? 6.1 : isSax ? 5.3 : 5.1;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(
        isSheng ? 5 : isSuona ? 22 : isSax ? 19 : 12,
        t + Math.min(0.28, dur * 0.45 + 0.1)
      );
      vib.connect(vibG);
      vibG.connect(osc.detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodesToStop.push(vib);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isSuona ? 0.34 : isSax ? 0.44 : 0.38), t + Math.min(attack, dur * 0.4));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3.2);

      mix.connect(f1);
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
    case 'french_horn': {
      // Expressive brass synthesis with characteristic velocity-driven filter bloom!
      const isTrumpet = instrument === 'trumpet';
      const attack = isTrumpet ? 0.048 : 0.09;
      const release = isTrumpet ? 0.16 : 0.28;
      const tailEnd = t + dur + release + 0.12;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.setValueAtTime(freq, t);
      osc2.detune.setValueAtTime(isTrumpet ? 4.5 : -6, t);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = isTrumpet ? 2.1 : 1.4;
      const startCut = Math.max(300, freq * (isTrumpet ? 1.6 : 1.1));
      const bloomCut = Math.min(isTrumpet ? 6200 : 2400, freq * (isTrumpet ? 5.5 + vel * 5.0 : 2.6 + vel * 3.0));
      const susCut = Math.max(420, bloomCut * 0.68);
      lp.frequency.setValueAtTime(startCut, t);
      lp.frequency.exponentialRampToValueAtTime(bloomCut, t + Math.min(attack * 1.4, dur * 0.4));
      lp.frequency.exponentialRampToValueAtTime(susCut, t + Math.min(0.45, dur));

      const bell = ctx.createBiquadFilter();
      bell.type = 'peaking';
      bell.frequency.value = isTrumpet ? 2100 : 520;
      bell.Q.value = 1.9;
      bell.gain.value = isTrumpet ? 6.5 : 5.5;

      const vib = ctx.createOscillator();
      vib.frequency.value = isTrumpet ? 5.4 : 4.6;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(isTrumpet ? 11 : 7, t + 0.28);
      vib.connect(vibG);
      vibG.connect(osc1.detune);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isTrumpet ? 0.36 : 0.4), t + Math.min(attack, dur * 0.45));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      osc1.connect(lp);
      osc2.connect(lp);
      lp.connect(bell);
      bell.connect(env);
      env.connect(trackOut);

      osc1.start(t);
      osc2.start(t);
      vib.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      vib.stop(tailEnd);
      registerStop(env.gain, [osc1, osc2, vib], release);
      break;
    }

    case 'hammond_organ':
    case 'pipe_organ':
    case 'accordion': {
      const isHammond = instrument === 'hammond_organ';
      const isPipe = instrument === 'pipe_organ';
      const attack = isPipe ? 0.032 : isHammond ? 0.012 : 0.05;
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
      lp.frequency.value = isPipe ? 5200 : isHammond ? 4200 : 3400;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isPipe ? 0.34 : 0.36), t + Math.min(attack, dur * 0.4));
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      mix.connect(lp);
      lp.connect(env);
      env.connect(trackOut);
      registerStop(env.gain, nodesToStop, release);
      break;
    }

    // ===== Modal Metallic, Mallet & World Idiophones =====
    case 'bianzhong':
    case 'vibraphone':
    case 'music_box':
    case 'kalimba':
    case 'handpan':
    case 'marimba': {
      const isBianzhong = instrument === 'bianzhong';
      const isVibe = instrument === 'vibraphone';
      const isMusicBox = instrument === 'music_box';
      const isKalimba = instrument === 'kalimba';
      const isHandpan = instrument === 'handpan';
      const isMarimba = instrument === 'marimba';

      const ringDur = isBianzhong
        ? Math.min(3.8, dur + 1.9)
        : isVibe || isHandpan
          ? Math.min(3.0, dur + 1.4)
          : isMusicBox
            ? Math.min(2.4, dur + 1.1)
            : isKalimba
              ? Math.min(1.8, dur + 0.85)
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
                : [
                    // Marimba rosewood bar: fundamental + 4th harmonic + wooden warmth
                    [1.0, 0.56, Math.max(0.28, ringDur * 0.78)],
                    [4.0, 0.24, 0.13],
                    [9.6, 0.06, 0.045],
                  ];

      const masterModal = ctx.createGain();
      masterModal.gain.value = 1;

      const nodes: AudioScheduledSourceNode[] = [];

      if (isVibe) {
        // Iconic motorized Vibraphone fan tremolo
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
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.06, mDecay));
        osc.connect(g);
        g.connect(masterModal);
        osc.start(t);
        osc.stop(tailEnd);
        nodes.push(osc);
      }

      // Characteristic strike / thumb / mallet transient
      const strike = ctx.createBufferSource();
      strike.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = isHandpan
        ? 480
        : isMarimba
          ? Math.min(2400, freq * 2.5)
          : isKalimba
            ? 2900
            : isMusicBox
              ? 6400
              : Math.min(5000, freq * 3.2);
      bp.Q.value = isHandpan ? 1.4 : 2.8;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(vel * (isMarimba ? 0.18 : isHandpan ? 0.22 : 0.16), t);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + (isMusicBox ? 0.01 : 0.02));
      strike.connect(bp);
      bp.connect(mg);
      mg.connect(masterModal);
      strike.start(t);
      strike.stop(t + 0.026);

      registerStop(masterModal.gain, nodes, isMarimba ? 0.25 : 0.45);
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

    case 'synth_supersaw': {
      const release = 0.28;
      const tailEnd = t + dur + release + 0.15;

      const detunes = [-14, -7, 0, 7, 14];
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2.4;
      lp.frequency.setValueAtTime(Math.min(12000, freq * 9), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(600, freq * 3), t + 0.22);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.24, t + 0.012);
      env.gain.setTargetAtTime(vel * 0.17, t + 0.03, 0.09);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      lp.connect(env);
      env.connect(trackOut);

      const oscs = detunes.map((d) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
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

    case 'choir_pad': {
      // Vocal "Ah" formant synthesis: 3 detuned sawtooth voices -> parallel vocal formants (650 / 1100 / 2650 Hz)
      const attack = Math.min(0.45, dur * 0.45 + 0.08);
      const release = 0.78;
      const tailEnd = t + dur + release + 0.22;

      const sourceBus = ctx.createGain();
      sourceBus.gain.value = 0.55;

      const formantSum = ctx.createGain();
      const formants: [hz: number, q: number, gain: number][] = [
        [650, 4.5, 1.0],
        [1080, 5.5, 0.78],
        [2650, 7.0, 0.36],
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

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.46, t + attack);
      env.gain.setTargetAtTime(0.0001, t + dur, release / 3);

      formantSum.connect(env);
      env.connect(trackOut);

      const oscs = [-10, 0, 10].map((d) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(freq, t);
        o.detune.setValueAtTime(d, t);
        o.connect(sourceBus);
        o.start(t);
        o.stop(tailEnd);
        return o;
      });
      registerStop(env.gain, oscs, release);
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

    case 'chiptune_lead': {
      // Retro 8-bit 25% pulse wave with crisp snappy gaming envelope & light fast vibrato
      const release = 0.08;
      const tailEnd = t + dur + release + 0.05;

      const osc = ctx.createOscillator();
      osc.setPeriodicWave(getPulse25Wave(ctx));
      osc.frequency.setValueAtTime(freq, t);

      const vib = ctx.createOscillator();
      vib.frequency.value = 6.5;
      const vibG = ctx.createGain();
      vibG.gain.setValueAtTime(0, t);
      vibG.gain.linearRampToValueAtTime(12, t + 0.18);
      vib.connect(vibG);
      vibG.connect(osc.detune);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 7200;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.28, t + 0.004);
      env.gain.setValueAtTime(vel * 0.24, t + Math.max(0.02, dur - 0.015));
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
  }

  return {
    stop: (releaseTime?: number) => {
      const r = releaseTime ?? ctx.currentTime;
      stopCallbacks.forEach((cb) => cb(r));
    },
  };
}

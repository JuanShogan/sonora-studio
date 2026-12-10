import { InstrumentId } from '../types/music';
import { midiToFreq } from '../utils/musicTheory';
import { renderKarplusStrongBuffer } from './karplusStrong';

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const clarinetWaveCache = new WeakMap<BaseAudioContext, PeriodicWave>();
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

function getClarinetWave(ctx: BaseAudioContext): PeriodicWave {
  const existing = clarinetWaveCache.get(ctx);
  if (existing) return existing;
  // Clarinet cylindrical closed-pipe spectrum: strong odd harmonics (1, 3, 5, 7, 9)
  const real = new Float32Array(12);
  const imag = new Float32Array([0, 1.0, 0.06, 0.72, 0.04, 0.42, 0.03, 0.22, 0.02, 0.11, 0.01, 0.05]);
  const wave = ctx.createPeriodicWave(real, imag);
  clarinetWaveCache.set(ctx, wave);
  return wave;
}

function getSoftDriveCurve(amount: number): Float32Array<ArrayBuffer> {
  const cached = distortionCurveCache.get(amount);
  if (cached) return cached;
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((1 + amount) * x) / (1 + amount * Math.abs(x));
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

function triggerPercussion(
  ctx: BaseAudioContext,
  instrument: 'drum_kit' | 'tanggu',
  midi: number,
  t: number,
  velocity: number,
  out: GainNode
) {
  const vel = Math.max(0.1, Math.min(1, velocity));
  const noiseBuf = getNoiseBuffer(ctx);

  // Normalize MIDI note to logical drum roles
  const isTanggu = instrument === 'tanggu';

  if (midi <= 36) {
    // Kick / 大堂鼓
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startHz = isTanggu ? 132 : 155;
    const endHz = isTanggu ? 58 : 42;
    const decay = isTanggu ? 0.42 : 0.26;
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(endHz, t + (isTanggu ? 0.14 : 0.075));

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vel * 0.95, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, t + decay);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + decay + 0.03);

    // Beater / drum-skin slap transient
    const click = ctx.createBufferSource();
    click.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = isTanggu ? 420 : 1400;
    bp.Q.value = 1.2;
    const cGain = ctx.createGain();
    cGain.gain.setValueAtTime(vel * (isTanggu ? 0.35 : 0.28), t);
    cGain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    click.connect(bp);
    bp.connect(cGain);
    cGain.connect(out);
    click.start(t);
    click.stop(t + 0.04);
    return;
  }

  if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
    // Snare / 鼓边击梆
    if (isTanggu) {
      // Crisp hardwood rim/clack
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(920, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.045);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.65, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(bp);
      bp.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.09);
      return;
    }

    // Acoustic Snare: tonal shell + crisp wire noise
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(215, t);
    body.frequency.exponentialRampToValueAtTime(128, t + 0.08);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(vel * 0.55, t);
    bGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    body.connect(bGain);
    bGain.connect(out);
    body.start(t);
    body.stop(t + 0.16);

    const wires = ctx.createBufferSource();
    wires.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(vel * 0.62, t);
    wGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    wires.connect(hp);
    hp.connect(wGain);
    wGain.connect(out);
    wires.start(t);
    wires.stop(t + 0.22);
    return;
  }

  if (midi === 42 || midi === 44) {
    // Closed Hi-Hat / 清脆木鱼
    if (isTanggu) {
      // Muyu hollow wooden temple block
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(790, t);
      osc.frequency.exponentialRampToValueAtTime(740, t + 0.055);
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 1580;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.58, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      const g2 = ctx.createGain();
      g2.gain.value = 0.25;
      osc.connect(g);
      osc2.connect(g2);
      g2.connect(g);
      g.connect(out);
      osc.start(t);
      osc2.start(t);
      osc.stop(t + 0.09);
      osc2.stop(t + 0.09);
      return;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.36, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    noise.connect(hp);
    hp.connect(g);
    g.connect(out);
    noise.start(t);
    noise.stop(t + 0.08);
    return;
  }

  if (midi === 46) {
    // Open Hi-Hat / 碰铃小钹
    if (isTanggu) {
      // Pengling shimmering high bronze chimes
      const freqs = [2860, 4290, 5740];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (0.22 / (idx + 1)), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.6);
      });
      return;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.36, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    noise.connect(hp);
    hp.connect(g);
    g.connect(out);
    noise.start(t);
    noise.stop(t + 0.38);
    return;
  }

  if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
    // Toms / 中堂鼓 & 高音梆子
    const pitchBase = midi <= 43 ? 98 : midi <= 47 ? 132 : 178;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isTanggu && midi >= 48 ? 1180 : pitchBase * 1.35, t);
    osc.frequency.exponentialRampToValueAtTime(isTanggu && midi >= 48 ? 960 : pitchBase, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.72, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isTanggu && midi >= 48 ? 0.08 : 0.3));
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + 0.32);
    return;
  }

  // Crash / Ride / 大锣 (49, 51, etc.)
  const isCrash = midi !== 51;
  if (isTanggu) {
    // Chinese Opera/Folk Gong (大锣 / 云锣)
    const partials = isCrash ? [168, 243, 355, 512, 748] : [660, 1325, 1990];
    const dur = isCrash ? 1.55 : 0.75;
    partials.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * 1.03, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.985, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * (0.24 / (idx * 0.55 + 1)), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    });
    return;
  }

  const ratios = [263, 400, 421, 474, 587, 845];
  const dur = isCrash ? 1.15 : 0.55;
  const bp = ctx.createBiquadFilter();
  bp.type = 'highpass';
  bp.frequency.value = isCrash ? 3800 : 5600;
  const env = ctx.createGain();
  env.gain.setValueAtTime(vel * (isCrash ? 0.34 : 0.26), t);
  env.gain.exponentialRampToValueAtTime(0.001, t + dur);
  bp.connect(env);
  env.connect(out);

  for (const r of ratios) {
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = r * (isCrash ? 1.25 : 1.8);
    osc.connect(bp);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }
}

/**
 * Schedules a single expressive note of any of the 19 instruments on any BaseAudioContext.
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

  const reverbMap: Record<InstrumentId, number> = {
    grand_piano: 0.26,
    electric_piano: 0.24,
    acoustic_guitar: 0.22,
    electric_guitar: 0.2,
    electric_bass: 0.06,
    synth_lead: 0.22,
    synth_pad: 0.42,
    drum_kit: 0.14,
    violin: 0.36,
    cello: 0.32,
    flute: 0.34,
    clarinet: 0.28,
    harp: 0.38,
    guzheng: 0.36,
    dizi: 0.35,
    pipa: 0.24,
    erhu: 0.36,
    bianzhong: 0.46,
    tanggu: 0.26,
    synth_supersaw: 0.18,
    synth_fm_bell: 0.4,
    synth_sub_bass: 0.05,
    synth_warm_pad: 0.5,
    guqin: 0.34,
    marimba: 0.2,
  };

  // Subtle stereo width for piano based on pitch (bass slightly left, treble slightly right)
  const effectivePan =
    instrument === 'grand_piano'
      ? Math.max(-1, Math.min(1, pan + ((midi - 60) / 48) * 0.28))
      : pan;

  const trackOut = createTrackOutput(
    ctx,
    destination,
    reverbSend,
    volume,
    effectivePan,
    reverbMap[instrument] ?? 0.25
  );

  // Percussion instruments
  if (instrument === 'drum_kit' || instrument === 'tanggu') {
    triggerPercussion(ctx, instrument, midi, t, vel, trackOut);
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
      // Multi-partial acoustic piano: unison detuned strings + bright harmonic + felt hammer transient
      const release = 0.45;
      const tailEnd = t + Math.min(3.2, dur + release);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const peakCutoff = Math.min(11000, freq * (3.5 + vel * 6.5));
      filter.frequency.setValueAtTime(peakCutoff, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 2.1), t + Math.min(1.6, dur + 0.4));
      filter.Q.value = 0.7;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.56, t + 0.007);
      env.gain.exponentialRampToValueAtTime(vel * 0.28, t + Math.min(0.45, dur * 0.7 + 0.12));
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
      g2.gain.value = 0.26;

      const osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.setValueAtTime(freq * 2.002, t);
      const g3 = ctx.createGain();
      g3.gain.value = 0.22;

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      osc3.connect(g3);
      g3.connect(filter);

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
      hammer.start(t);
      osc1.stop(tailEnd);
      osc2.stop(tailEnd);
      osc3.stop(tailEnd);
      hammer.stop(t + 0.03);
      registerStop(env.gain, [osc1, osc2, osc3], release);
      break;
    }

    case 'electric_piano': {
      // Rhodes Electric Piano: warm sine body + decaying FM bell tine + gentle tremolo
      const release = 0.35;
      const tailEnd = t + Math.min(2.8, dur + release);

      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, t);

      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.setValueAtTime(freq * 7, t);
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * 1.4 * vel, t);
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

      // Gentle Rhodes tremolo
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

    case 'acoustic_guitar':
    case 'electric_guitar':
    case 'harp':
    case 'guzheng':
    case 'pipa': {
      const isGuzheng = instrument === 'guzheng';
      const isPipa = instrument === 'pipa';
      const isElectric = instrument === 'electric_guitar';
      const isHarp = instrument === 'harp';

      const pluckDur = isPipa
        ? Math.min(1.4, dur + 0.5)
        : isGuzheng || isHarp
          ? Math.min(3.2, dur + 1.45)
          : Math.min(2.4, dur + 0.85);

      const buf = renderKarplusStrongBuffer(ctx, {
        freq,
        durationSec: pluckDur,
        sampleRate: ctx.sampleRate,
        brightness: isGuzheng ? 0.84 : isPipa ? 0.78 : isElectric ? 0.86 : isHarp ? 0.62 : 0.72,
        decay: isPipa ? 0.991 : isGuzheng || isHarp ? 0.9978 : isElectric ? 0.9965 : 0.9958,
        pickPosition: isPipa ? 0.14 : isGuzheng ? 0.21 : isHarp ? 0.42 : isElectric ? 0.24 : 0.3,
        attackCrispness: isPipa ? 0.95 : isGuzheng ? 0.86 : isHarp ? 0.48 : 0.75,
      });

      const src = ctx.createBufferSource();
      src.buffer = buf;

      // Guzheng characteristic subtle upward grace/shimmer vibrato on longer notes
      if (isGuzheng && dur >= 0.45) {
        const vib = ctx.createOscillator();
        vib.frequency.value = 5.4;
        const vibGain = ctx.createGain();
        vibGain.gain.setValueAtTime(0, t);
        vibGain.gain.linearRampToValueAtTime(14, t + 0.25); // gentle 14-cent 吟揉 shimmer
        vib.connect(vibGain);
        vibGain.connect(src.detune);
        vib.start(t);
        vib.stop(t + pluckDur);
      }

      let chain: AudioNode = src;

      if (isElectric) {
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
        // Pipa resonant pear-wood body formants (crisp nasal clarity)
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

        // Crisp plectrum snap transient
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
      const gainScale = isElectric ? 0.44 : isPipa ? 0.62 : 0.68;
      env.gain.setValueAtTime(vel * gainScale, t);
      // Let plucked strings ring gracefully past short written durations
      const releaseStart = t + Math.max(dur, isPipa ? 0.16 : 0.45);
      env.gain.setTargetAtTime(0.0001, releaseStart, isHarp || isGuzheng ? 0.35 : 0.18);

      chain.connect(env);
      env.connect(trackOut);

      src.start(t);
      src.stop(t + pluckDur + 0.05);
      registerStop(env.gain, [src], isHarp || isGuzheng ? 0.45 : 0.18);
      break;
    }

    case 'electric_bass': {
      const release = 0.16;
      const tailEnd = t + dur + release + 0.08;

      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, t);

      const growl = ctx.createOscillator();
      growl.type = 'sawtooth';
      growl.frequency.setValueAtTime(freq, t);
      const growlGain = ctx.createGain();
      growlGain.gain.value = 0.42;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(Math.min(2600, freq * (4.5 + vel * 5)), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(180, freq * 2.2), t + 0.14);
      lp.Q.value = 1.4;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.72, t + 0.008);
      env.gain.exponentialRampToValueAtTime(vel * 0.46, t + Math.min(0.35, dur));
      env.gain.setTargetAtTime(0.0001, t + dur, 0.06);

      sub.connect(lp);
      growl.connect(growlGain);
      growlGain.connect(lp);
      lp.connect(env);
      env.connect(trackOut);

      sub.start(t);
      growl.start(t);
      sub.stop(tailEnd);
      growl.stop(tailEnd);
      registerStop(env.gain, [sub, growl], release);
      break;
    }

    case 'violin':
    case 'cello':
    case 'erhu': {
      const isCello = instrument === 'cello';
      const isErhu = instrument === 'erhu';
      const attack = isErhu ? 0.085 : isCello ? 0.12 : 0.095;
      const release = isCello ? 0.28 : 0.22;
      const tailEnd = t + dur + release + 0.15;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      const osc2 = ctx.createOscillator();
      osc2.type = isErhu ? 'triangle' : 'sawtooth';

      // Expressive subtle pitch scoop for Erhu (二胡滑音起音)
      if (isErhu) {
        osc1.frequency.setValueAtTime(freq * 0.968, t);
        osc1.frequency.exponentialRampToValueAtTime(freq, t + 0.085);
        osc2.frequency.setValueAtTime(freq * 1.936, t);
        osc2.frequency.exponentialRampToValueAtTime(freq * 2, t + 0.085);
      } else {
        osc1.frequency.setValueAtTime(freq, t);
        osc2.frequency.setValueAtTime(freq * (isCello ? 0.9985 : 1.0022), t);
      }

      // Expressive delayed vibrato
      const vib = ctx.createOscillator();
      vib.frequency.value = isErhu ? 5.8 : isCello ? 4.7 : 5.5;
      const vibDepth = ctx.createGain();
      vibDepth.gain.setValueAtTime(0, t);
      vibDepth.gain.linearRampToValueAtTime(isErhu ? 26 : isCello ? 12 : 16, t + Math.min(0.32, dur * 0.5 + 0.12));
      vib.connect(vibDepth);
      vibDepth.connect(osc1.detune);
      vibDepth.connect(osc2.detune);

      const mix = ctx.createGain();
      const g2 = ctx.createGain();
      g2.gain.value = isErhu ? 0.34 : 0.45;
      osc1.connect(mix);
      osc2.connect(g2);
      g2.connect(mix);

      // Instrument body formants
      const f1 = ctx.createBiquadFilter();
      f1.type = 'peaking';
      f1.frequency.value = isErhu ? 1280 : isCello ? 210 : 440;
      f1.Q.value = isErhu ? 3.2 : 1.5;
      f1.gain.value = isErhu ? 10 : 5;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.value = isErhu ? 3100 : isCello ? 1900 : 4200;
      f2.Q.value = isErhu ? 1.8 : 0.9;

      // Subtle bow-hair rosin noise
      const bow = ctx.createBufferSource();
      bow.buffer = getNoiseBuffer(ctx);
      const bowBp = ctx.createBiquadFilter();
      bowBp.type = 'bandpass';
      bowBp.frequency.value = isCello ? 1100 : 2800;
      bowBp.Q.value = 1.8;
      const bowGain = ctx.createGain();
      bowGain.gain.value = 0.045;
      bow.connect(bowBp);
      bowBp.connect(bowGain);
      bowGain.connect(f2);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * (isErhu ? 0.38 : 0.34), t + Math.min(attack, dur * 0.5));
      env.gain.setValueAtTime(vel * (isErhu ? 0.35 : 0.32), t + Math.max(0.02, dur - 0.03));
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

    case 'flute':
    case 'dizi':
    case 'clarinet': {
      const isDizi = instrument === 'dizi';
      const isClarinet = instrument === 'clarinet';
      const attack = isClarinet ? 0.05 : 0.065;
      const release = 0.18;
      const tailEnd = t + dur + release + 0.12;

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
        // Flute / Dizi second harmonic
        const h2 = ctx.createOscillator();
        h2.type = 'sine';
        h2.frequency.setValueAtTime(freq * 2, t);
        const h2g = ctx.createGain();
        h2g.gain.value = isDizi ? 0.28 : 0.18;
        h2.connect(h2g);
        h2g.connect(mix);
        h2.start(t);
        h2.stop(tailEnd);
        nodesToStop.push(h2);
      }

      if (isDizi) {
        // Authentic Dizi dimo (笛膜) bright buzzing high-harmonic resonance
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

      // Breath air noise chiff
      const breath = ctx.createBufferSource();
      breath.buffer = getNoiseBuffer(ctx);
      const bBp = ctx.createBiquadFilter();
      bBp.type = 'bandpass';
      bBp.frequency.value = Math.min(6000, freq * (isClarinet ? 1.8 : 2.6));
      bBp.Q.value = 2.0;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(vel * (isClarinet ? 0.05 : 0.16), t);
      bGain.gain.exponentialRampToValueAtTime(vel * 0.035, t + 0.09);
      breath.connect(bBp);
      bBp.connect(bGain);
      bGain.connect(mix);
      breath.start(t);
      breath.stop(tailEnd);
      nodesToStop.push(breath);

      // Gentle woodwind vibrato
      const vib = ctx.createOscillator();
      vib.frequency.value = isDizi ? 5.6 : 5.0;
      const vibGain = ctx.createGain();
      vibGain.gain.setValueAtTime(0, t);
      vibGain.gain.linearRampToValueAtTime(isClarinet ? 7 : 14, t + 0.25);
      vib.connect(vibGain);
      vibGain.connect(osc.detune);
      vib.start(t);
      vib.stop(tailEnd);
      nodesToStop.push(vib);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = isClarinet ? 2600 : isDizi ? 6500 : 4800;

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

    case 'bianzhong': {
      // Bronze Bianzhong (曾侯乙编钟): authentic non-harmonic metallic bell partials + slow shimmer beat
      const bellDur = Math.min(3.8, dur + 1.9);
      const tailEnd = t + bellDur + 0.1;
      const modes: [ratio: number, amp: number, decaySec: number][] = [
        [1.0, 0.48, bellDur * 0.85],
        [1.003, 0.22, bellDur * 0.8], // dual-tone shimmer beat
        [2.01, 0.24, bellDur * 0.55],
        [2.756, 0.16, bellDur * 0.42],
        [4.07, 0.1, bellDur * 0.28],
        [5.404, 0.06, bellDur * 0.18],
      ];

      const masterBell = ctx.createGain();
      masterBell.gain.value = 1;
      masterBell.connect(trackOut);

      const nodes: AudioScheduledSourceNode[] = [];
      for (const [ratio, amp, mDecay] of modes) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * ratio, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vel * amp, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.12, mDecay));
        osc.connect(g);
        g.connect(masterBell);
        osc.start(t);
        osc.stop(tailEnd);
        nodes.push(osc);
      }

      // Wooden mallet strike transient
      const mallet = ctx.createBufferSource();
      mallet.buffer = getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(5000, freq * 3.2);
      bp.Q.value = 3;
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(vel * 0.2, t);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      mallet.connect(bp);
      bp.connect(mg);
      mg.connect(masterBell);
      mallet.start(t);
      mallet.stop(t + 0.025);

      registerStop(masterBell.gain, nodes, 0.5);
      break;
    }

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
      env.gain.linearRampToValueAtTime(vel * 0.4, t + 0.008);
      env.gain.setTargetAtTime(vel * 0.28, t + 0.02, 0.12);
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

    case 'guqin': {
      const release = 0.6;
      const tailEnd = t + dur + release + 0.2;

      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(freq, t);

      const overtone = ctx.createOscillator();
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, t);
      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.4, t);
      overtoneGain.gain.exponentialRampToValueAtTime(0.02, t + 0.6);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(Math.min(5200, freq * 7), t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(500, freq * 2), t + 0.35);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.3, t + 0.006);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0004, vel * 0.06), t + Math.max(0.3, dur));
      env.gain.setTargetAtTime(0.0001, t + Math.max(0.35, dur), release / 3);

      body.connect(lp);
      overtone.connect(overtoneGain);
      overtoneGain.connect(lp);
      lp.connect(env);
      env.connect(trackOut);
      body.start(t);
      overtone.start(t);
      body.stop(tailEnd);
      overtone.stop(tailEnd);
      registerStop(env.gain, [body, overtone], release);
      break;
    }

    case 'marimba': {
      const release = 0.35;
      const tailEnd = t + dur + release + 0.12;

      const fundamental = ctx.createOscillator();
      fundamental.type = 'sine';
      fundamental.frequency.setValueAtTime(freq, t);

      const bar = ctx.createOscillator();
      bar.type = 'sine';
      bar.frequency.setValueAtTime(freq * 4, t);
      const barGain = ctx.createGain();
      barGain.gain.setValueAtTime(0.34, t);
      barGain.gain.exponentialRampToValueAtTime(0.01, t + 0.14);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(vel * 0.32, t + 0.004);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0004, vel * 0.04), t + Math.max(0.28, dur));
      env.gain.setTargetAtTime(0.0001, t + Math.max(0.3, dur), release / 3);

      fundamental.connect(env);
      bar.connect(barGain);
      barGain.connect(env);
      env.connect(trackOut);
      fundamental.start(t);
      bar.start(t);
      fundamental.stop(tailEnd);
      bar.stop(tailEnd);
      registerStop(env.gain, [fundamental, bar], release);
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

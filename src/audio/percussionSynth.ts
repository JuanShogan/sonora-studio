export type PercussionInstrumentId =
  | 'drum_kit'
  | 'tanggu'
  | 'drum_808'
  | 'latin_percussion'
  | 'drum_edm_909'
  | 'drum_jazz_brush'
  | 'drum_lofi_vinyl'
  | 'drum_orchestral_taiko'
  | 'chinese_war_drums'
  | 'drum_industrial_war';

function triggerPitchBody(
  ctx: BaseAudioContext,
  out: AudioNode,
  t: number,
  startHz: number,
  endHz: number,
  dropSec: number,
  decaySec: number,
  amp: number,
  type: OscillatorType = 'sine',
  lowpassHz?: number
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(startHz, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + dropSec);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0008, t + decaySec);

  if (lowpassHz) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lowpassHz;
    osc.connect(lp);
    lp.connect(g);
  } else {
    osc.connect(g);
  }
  g.connect(out);
  osc.start(t);
  osc.stop(t + decaySec + 0.04);
}

function triggerFilteredNoise(
  ctx: BaseAudioContext,
  out: AudioNode,
  noiseBuf: AudioBuffer,
  t: number,
  filterType: BiquadFilterType,
  freq: number,
  q: number,
  attackSec: number,
  decaySec: number,
  amp: number
): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const flt = ctx.createBiquadFilter();
  flt.type = filterType;
  flt.frequency.value = freq;
  flt.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0008, t);
  g.gain.linearRampToValueAtTime(amp, t + Math.max(0.002, attackSec));
  g.gain.exponentialRampToValueAtTime(0.0008, t + decaySec);
  src.connect(flt);
  flt.connect(g);
  g.connect(out);
  src.start(t);
  src.stop(t + decaySec + 0.03);
}

export function triggerPercussionVoice(
  ctx: BaseAudioContext,
  instrument: PercussionInstrumentId,
  midi: number,
  t: number,
  velocity: number,
  out: GainNode,
  noiseBuf: AudioBuffer
): void {
  const vel = Math.max(0.1, Math.min(1, velocity));

  // ===== Latin Percussion Kit (Conga, Bongo, Shaker, Claves, Cowbell, Agogo) =====
  if (instrument === 'latin_percussion') {
    if (midi <= 36) {
      // Low Conga
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(205, t);
      osc.frequency.exponentialRampToValueAtTime(132, t + 0.085);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vel * 0.85, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.31);

      const palm = ctx.createBufferSource();
      palm.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 680;
      bp.Q.value = 1.6;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(vel * 0.28, t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
      palm.connect(bp);
      bp.connect(pg);
      pg.connect(out);
      palm.start(t);
      palm.stop(t + 0.03);
      return;
    }

    if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
      // High Conga Open / Slap
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.exponentialRampToValueAtTime(225, t + 0.065);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.72, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.22);

      const slap = ctx.createBufferSource();
      slap.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 2.0;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(vel * 0.42, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
      slap.connect(bp);
      bp.connect(sg);
      sg.connect(out);
      slap.start(t);
      slap.stop(t + 0.04);
      return;
    }

    if (midi === 42 || midi === 44) {
      // Crisp Latin Shaker
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 6800;
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vel * 0.36, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(t);
      src.stop(t + 0.095);
      return;
    }

    if (midi === 46) {
      // Hollow Rosewood Claves
      [2460, 2515].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (idx === 0 ? 0.48 : 0.28), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.048);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.06);
      });
      return;
    }

    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      // Low & High Bongos
      const isHi = midi >= 47;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isHi ? 445 : 300, t);
      osc.frequency.exponentialRampToValueAtTime(isHi ? 345 : 215, t + 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.74, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (isHi ? 0.14 : 0.19));
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.22);
      return;
    }

    if (midi === 56) {
      // Latin Cha-Cha Cowbell
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1120;
      bp.Q.value = 2.6;
      const env = ctx.createGain();
      env.gain.setValueAtTime(vel * 0.56, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      bp.connect(env);
      env.connect(out);
      [560, 845].forEach((f) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        o.connect(bp);
        o.start(t);
        o.stop(t + 0.26);
      });
      return;
    }

    // Agogo Bell (49 / 51)
    const baseF = midi === 51 ? 1140 : 1480;
    [1, 1.48, 2.32].forEach((r, idx) => {
      const o = ctx.createOscillator();
      o.type = idx === 0 ? 'triangle' : 'sine';
      o.frequency.value = baseF * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * (0.38 / (idx + 1)), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (idx === 0 ? 0.42 : 0.18));
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + 0.45);
    });
    return;
  }

  // ===== TR-808 Classic Electronic Drum Machine =====
  if (instrument === 'drum_808') {
    if (midi <= 36) {
      // Deep booming 808 Sub Kick
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(148, t);
      osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.45);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vel * 0.96, t + 0.003);
      gain.gain.exponentialRampToValueAtTime(vel * 0.55, t + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.62);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;

      osc.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.66);

      // Tight punch click
      const click = ctx.createOscillator();
      click.type = 'triangle';
      click.frequency.setValueAtTime(980, t);
      click.frequency.exponentialRampToValueAtTime(140, t + 0.014);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(vel * 0.25, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
      click.connect(cg);
      cg.connect(out);
      click.start(t);
      click.stop(t + 0.022);
      return;
    }

    if (midi === 39) {
      // Iconic 808 Hand Clap (3 micro-bursts + bandpass tail)
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1220;
      bp.Q.value = 1.6;
      bp.connect(out);

      const offsets = [0, 0.011, 0.022, 0.034];
      offsets.forEach((off, idx) => {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        const g = ctx.createGain();
        const isTail = idx === offsets.length - 1;
        g.gain.setValueAtTime(vel * (isTail ? 0.58 : 0.46), t + off);
        g.gain.exponentialRampToValueAtTime(0.001, t + off + (isTail ? 0.19 : 0.014));
        src.connect(g);
        g.connect(bp);
        src.start(t + off);
        src.stop(t + off + (isTail ? 0.21 : 0.018));
      });
      return;
    }

    if (midi === 37 || midi === 38 || midi === 40) {
      // Crisp 808 Snare: dual sine resonators + snappy noise
      [182, 332].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * 0.85, t + 0.07);
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (idx === 0 ? 0.52 : 0.34), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.16);
      });

      const snap = ctx.createBufferSource();
      snap.buffer = noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1650;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(vel * 0.6, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
      snap.connect(hp);
      hp.connect(sg);
      sg.connect(out);
      snap.start(t);
      snap.stop(t + 0.21);
      return;
    }

    if (midi === 56) {
      // Iconic TR-808 Cowbell (540 Hz + 800 Hz square waves -> bandpass)
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1050;
      bp.Q.value = 2.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, t);
      env.gain.linearRampToValueAtTime(vel * 0.55, t + 0.003);
      env.gain.exponentialRampToValueAtTime(vel * 0.18, t + 0.055);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      bp.connect(env);
      env.connect(out);

      [540, 800].forEach((f) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        o.connect(bp);
        o.start(t);
        o.stop(t + 0.36);
      });
      return;
    }

    if (midi === 42 || midi === 44 || midi === 46) {
      // Metallic 808 Hi-Hats (6-oscillator inharmonic square bank)
      const isOpen = midi === 46;
      const dur = isOpen ? 0.42 : 0.06;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6800;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 9800;
      bp.Q.value = 0.8;
      const env = ctx.createGain();
      env.gain.setValueAtTime(vel * (isOpen ? 0.36 : 0.32), t);
      env.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      hp.connect(bp);
      bp.connect(env);
      env.connect(out);

      const ratios = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
      ratios.forEach((f) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = f;
        o.connect(hp);
        o.start(t);
        o.stop(t + dur + 0.02);
      });
      return;
    }

    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      // 808 Analog Toms
      const pitch = midi <= 43 ? 92 : midi <= 47 ? 130 : 184;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(pitch * 1.4, t);
      osc.frequency.exponentialRampToValueAtTime(pitch, t + 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.78, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.31);
      return;
    }

    // 808 Cymbal (49 / 51)
    const dur = midi === 51 ? 0.65 : 1.05;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4600;
    const env = ctx.createGain();
    env.gain.setValueAtTime(vel * 0.34, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);
    hp.connect(env);
    env.connect(out);
    [205.3, 304.4, 369.6, 522.7, 540.0, 800.0].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f * 1.35;
      o.connect(hp);
      o.start(t);
      o.stop(t + dur + 0.03);
    });
    return;
  }

  // ===== TR-909 EDM / House Punch Drum Machine =====
  if (instrument === 'drum_edm_909') {
    if (midi <= 36) {
      // Punchy 909 kick: tight sub sweep + aggressive upper click
      triggerPitchBody(ctx, out, t, 178, 46, 0.042, 0.3, vel * 0.96, 'sine', 420);
      triggerPitchBody(ctx, out, t, 1450, 180, 0.014, 0.025, vel * 0.38, 'triangle');
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 2400, 1.4, 0.002, 0.018, vel * 0.24);
      return;
    }
    if (midi === 39) {
      // Crisp 909 Hand Clap (4 staggered bursts)
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1580;
      bp.Q.value = 1.4;
      bp.connect(out);
      [0, 0.009, 0.018, 0.028].forEach((off, idx) => {
        const tail = idx === 3;
        triggerFilteredNoise(ctx, bp, noiseBuf, t + off, 'highpass', 850, 0.7, 0.002, tail ? 0.21 : 0.014, vel * (tail ? 0.56 : 0.45));
      });
      return;
    }
    if (midi === 37 || midi === 38 || midi === 40) {
      triggerPitchBody(ctx, out, t, 198, 134, 0.048, 0.13, vel * 0.54, 'triangle');
      triggerPitchBody(ctx, out, t, 342, 235, 0.042, 0.11, vel * 0.3, 'sine');
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', 2100, 0.8, 0.002, 0.18, vel * 0.64);
      return;
    }
    if (midi === 42 || midi === 44 || midi === 46) {
      const isOpen = midi === 46;
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', isOpen ? 6900 : 8100, 0.9, 0.002, isOpen ? 0.38 : 0.055, vel * (isOpen ? 0.38 : 0.32));
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      const base = midi <= 43 ? 98 : midi <= 47 ? 136 : 186;
      triggerPitchBody(ctx, out, t, base * 1.55, base, 0.065, 0.24, vel * 0.76, 'sine');
      return;
    }
    const isRide = midi === 51;
    const dur = isRide ? 0.72 : 1.05;
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', isRide ? 6200 : 4200, 0.8, 0.003, dur, vel * (isRide ? 0.28 : 0.36));
    return;
  }

  // ===== Jazz Brush Acoustic Kit =====
  if (instrument === 'drum_jazz_brush') {
    if (midi <= 36) {
      triggerPitchBody(ctx, out, t, 118, 52, 0.065, 0.24, vel * 0.84, 'sine', 620);
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 720, 0.9, 0.004, 0.04, vel * 0.18);
      return;
    }
    if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
      // Iconic wire brush swish + delicate ghost tap
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 3800, 0.95, 0.018, 0.26, vel * 0.44);
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', 5400, 0.7, 0.004, 0.14, vel * 0.22);
      triggerPitchBody(ctx, out, t, 235, 165, 0.035, 0.075, vel * 0.22, 'triangle');
      return;
    }
    if (midi === 42 || midi === 44 || midi === 46) {
      const isOpen = midi === 46;
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', isOpen ? 5600 : 4800, 1.1, isOpen ? 0.01 : 0.004, isOpen ? 0.34 : 0.055, vel * (isOpen ? 0.28 : 0.22));
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      const base = midi <= 43 ? 108 : midi <= 47 ? 145 : 192;
      triggerPitchBody(ctx, out, t, base * 1.24, base, 0.085, 0.28, vel * 0.68, 'sine');
      return;
    }
    // Sizzle Jazz Ride / Swell Crash
    const isRide = midi === 51;
    const dur = isRide ? 0.85 : 1.15;
    if (isRide) {
      triggerPitchBody(ctx, out, t, 1940, 1920, 0.02, 0.14, vel * 0.16, 'sine');
    }
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', isRide ? 6400 : 4400, 0.85, isRide ? 0.004 : 0.035, dur, vel * (isRide ? 0.28 : 0.26));
    return;
  }

  // ===== Lo-Fi Dusty Vinyl Drums =====
  if (instrument === 'drum_lofi_vinyl') {
    if (midi <= 36) {
      // Warm muffled vinyl kick
      triggerPitchBody(ctx, out, t, 134, 46, 0.055, 0.26, vel * 0.92, 'sine', 340);
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 480, 1.0, 0.003, 0.035, vel * 0.22);
      return;
    }
    if (midi === 39) {
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 1420, 1.3, 0.004, 0.13, vel * 0.48);
      return;
    }
    if (midi === 37 || midi === 38 || midi === 40) {
      triggerPitchBody(ctx, out, t, 176, 118, 0.06, 0.12, vel * 0.56, 'triangle', 950);
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 1950, 0.85, 0.004, 0.16, vel * 0.5);
      return;
    }
    if (midi === 42 || midi === 44 || midi === 46) {
      const isOpen = midi === 46;
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 4900, 1.15, 0.008, isOpen ? 0.26 : 0.055, vel * 0.26);
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      const base = midi <= 43 ? 90 : midi <= 47 ? 122 : 162;
      triggerPitchBody(ctx, out, t, base * 1.28, base, 0.09, 0.24, vel * 0.68, 'sine', 920);
      return;
    }
    if (midi === 51) {
      // Warm Lo-Fi Shaker
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 5800, 1.3, 0.015, 0.09, vel * 0.3);
      return;
    }
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 3200, 0.75, 0.005, 0.75, vel * 0.28);
    return;
  }

  // ===== Modern Warfare Industrial War Drums (现代战争电影级深沉巨鼓与工业打击) =====
  if (instrument === 'drum_industrial_war') {
    if (midi <= 36) {
      // Giant Cavernous War Drum: deep 34-112Hz sub-shake + taut leather mallet punch (clear attack, huge room)
      triggerPitchBody(ctx, out, t, 112, 34, 0.15, 1.15, vel * 0.98, 'sine');
      triggerPitchBody(ctx, out, t, 168, 62, 0.095, 0.58, vel * 0.62, 'triangle', 480);
      triggerPitchBody(ctx, out, t + 0.008, 82, 40, 0.16, 0.88, vel * 0.44, 'sine');
      // Crisp warm leather mallet slap (450-900Hz) so every hit cuts clearly through orchestra
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 620, 0.85, 0.002, 0.075, vel * 0.56);
      return;
    }
    if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
      // Explosive Heavy Cinematic War Snare Ensemble (punchy chest slam + crisp gated industrial snap)
      [0, 0.013, 0.026].forEach((off, idx) => {
        const s = idx === 0 ? 1.0 : idx === 1 ? 0.84 : 0.58;
        triggerPitchBody(ctx, out, t + off, 196 - idx * 14, 94 - idx * 6, 0.06, 0.28, vel * 0.64 * s, 'triangle', 760);
        triggerFilteredNoise(ctx, out, noiseBuf, t + off, 'bandpass', 1650 + idx * 240, 0.72, 0.002, 0.26, vel * 0.52 * s);
      });
      return;
    }
    if (midi === 42 || midi === 44) {
      // Muted dark metallic tactical percussion tick (warmly filtered, never tinny)
      [1180, 1890, 2740].forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (0.18 / (idx + 1)), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.065);
      });
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 2100, 1.2, 0.002, 0.045, vel * 0.18);
      return;
    }
    if (midi === 46) {
      // Dark cinematic industrial cymbal swell/crash (warmly lowpassed at 3.2kHz)
      [340, 565, 890, 1380, 2120].forEach((f, idx) => {
        triggerPitchBody(ctx, out, t, f, f * 0.985, 0.35, 1.15, vel * (0.12 / (idx * 0.4 + 1)), 'triangle', 2600);
      });
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 1850, 0.55, 0.008, 1.15, vel * 0.32);
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      if (midi >= 48) {
        // Warm taut tactical high tom / darbuka body
        triggerPitchBody(ctx, out, t, 225, 114, 0.06, 0.28, vel * 0.76, 'triangle', 980);
        triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 1100, 0.9, 0.002, 0.06, vel * 0.28);
      } else {
        // Massive resonant low war tom (Intro & Drop signature)
        triggerPitchBody(ctx, out, t, 134, 56, 0.11, 0.62, vel * 0.9, 'sine');
        triggerPitchBody(ctx, out, t, 188, 92, 0.08, 0.38, vel * 0.44, 'triangle', 460);
        triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 520, 0.9, 0.003, 0.08, vel * 0.32);
      }
      return;
    }
    if (midi === 51) {
      // Heavy Dark Steel Anvil hit (warmly lowpassed metallic punch)
      [580, 995, 1590, 2480].forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = idx % 2 === 0 ? 'triangle' : 'sine';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(vel * (0.24 / (idx * 0.45 + 1)), t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0008, t + (0.65 - idx * 0.08));
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.72);
      });
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 2200, 1.0, 0.002, 0.16, vel * 0.22);
      return;
    }
    // Nuclear Cinematic Sub Impact & Cavernous Dark Wind Tail (49)
    triggerPitchBody(ctx, out, t, 96, 27, 0.28, 2.35, vel * 0.98, 'sine');
    triggerPitchBody(ctx, out, t, 138, 42, 0.22, 1.65, vel * 0.52, 'triangle', 280);
    [110, 184, 296, 465, 740].forEach((f, idx) => {
      triggerPitchBody(ctx, out, t, f * 1.01, f * 0.96, 0.75, 2.4, vel * (0.14 / (idx * 0.5 + 1)), 'sine', 1400);
    });
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 780, 0.55, 0.04, 2.1, vel * 0.34);
    return;
  }

  // ===== Chinese Epic War Drums & Giant Gong (国风史诗战鼓大锣) =====
  if (instrument === 'chinese_war_drums') {
    if (midi <= 36) {
      // 巨型大堂战鼓：震胸亚低频 + 巨型牛皮鼓腔 + 沉重木槌冲击瞬态
      triggerPitchBody(ctx, out, t, 118, 37, 0.16, 0.92, vel * 0.98, 'sine');
      triggerPitchBody(ctx, out, t, 172, 74, 0.11, 0.56, vel * 0.54, 'triangle', 460);
      triggerPitchBody(ctx, out, t + 0.008, 92, 48, 0.14, 0.72, vel * 0.42, 'sine');
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 680, 1.0, 0.002, 0.09, vel * 0.44);
      return;
    }
    if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
      // 千军齐敲双槌战鼓合奏：3 声部微时差滚击 + 鼓面爆裂冲击
      [0, 0.015, 0.031].forEach((off, idx) => {
        const s = idx === 0 ? 0.72 : idx === 1 ? 1.0 : 0.64;
        triggerPitchBody(ctx, out, t + off, 185 - idx * 14, 92 - idx * 8, 0.075, 0.34, vel * 0.56 * s, 'triangle', 720);
        triggerFilteredNoise(ctx, out, noiseBuf, t + off, 'bandpass', 1850 + idx * 240, 0.85, 0.002, 0.24, vel * 0.46 * s);
      });
      return;
    }
    if (midi === 42 || midi === 44) {
      // 戏曲硬木梆子
      [1680, 2340, 3120].forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (idx === 0 ? 0.45 : idx === 1 ? 0.28 : 0.14), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.065);
      });
      return;
    }
    if (midi === 46) {
      // 戏曲大铙 / 炸裂大镲：厚重金属冲击 + 长尾高频颤音
      const metalPartials = [520, 785, 1190, 1680, 2410, 3380];
      metalPartials.forEach((f, idx) => {
        triggerPitchBody(ctx, out, t, f * 1.02, f * 0.99, 0.28, 1.05, vel * (0.14 / (idx * 0.35 + 1)), 'square', 4600);
      });
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', 2400, 0.75, 0.006, 1.15, vel * 0.42);
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      if (midi >= 48) {
        // 高音排鼓 / 击边滚奏
        triggerPitchBody(ctx, out, t, 265, 138, 0.06, 0.24, vel * 0.72, 'triangle', 1100);
        triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 2200, 1.4, 0.002, 0.065, vel * 0.34);
      } else {
        // 低音排鼓连打
        triggerPitchBody(ctx, out, t, 152, 82, 0.08, 0.38, vel * 0.84, 'sine');
        triggerPitchBody(ctx, out, t, 228, 124, 0.06, 0.22, vel * 0.34, 'triangle', 580);
        triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 950, 1.1, 0.002, 0.055, vel * 0.26);
      }
      return;
    }
    if (midi === 51) {
      // 史诗铁砧 / 刀剑金石撞击 (Epic Anvil)
      [880, 1435, 2190, 3360, 4820].forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = idx % 2 === 0 ? 'square' : 'triangle';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(vel * (0.24 / (idx * 0.45 + 1)), t + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0008, t + (0.62 - idx * 0.07));
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.68);
      });
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 3600, 1.2, 0.001, 0.14, vel * 0.32);
      return;
    }
    // 巨型响铜大锣 (49)：初击 + 0.16s 金属膨胀散射 + 2.6s 轰鸣长尾
    const gongPartials = [84, 129, 198, 286, 412, 594, 835, 1180];
    gongPartials.forEach((f, idx) => {
      const o = ctx.createOscillator();
      o.type = idx % 2 === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f * 1.025, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.982, t + 0.48);
      const g = ctx.createGain();
      const peak = vel * (0.24 / (idx * 0.48 + 1));
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(peak * 0.72, t + 0.014);
      g.gain.linearRampToValueAtTime(peak, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 2.6);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + 2.7);
    });
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 1650, 0.65, 0.06, 1.85, vel * 0.28);
    return;
  }

  // ===== Orchestral Taiko & Epic Cinematic Percussion =====
  if (instrument === 'drum_orchestral_taiko') {
    if (midi <= 36) {
      // Massive O-Daiko sub-boom + resonant skin
      triggerPitchBody(ctx, out, t, 98, 36, 0.14, 0.75, vel * 0.95, 'sine');
      triggerPitchBody(ctx, out, t, 148, 66, 0.09, 0.42, vel * 0.48, 'triangle', 420);
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'lowpass', 560, 1.1, 0.003, 0.075, vel * 0.36);
      return;
    }
    if (midi === 37 || midi === 38 || midi === 39 || midi === 40) {
      // Epic orchestral snare ensemble flam
      [0, 0.018].forEach((off, idx) => {
        const s = idx === 0 ? 0.62 : 1.0;
        triggerPitchBody(ctx, out, t + off, 210, 138, 0.05, 0.16, vel * 0.42 * s, 'triangle');
        triggerFilteredNoise(ctx, out, noiseBuf, t + off, 'bandpass', 2250, 0.9, 0.002, 0.22, vel * 0.56 * s);
      });
      return;
    }
    if (midi === 42 || midi === 44) {
      // Crisp Japanese Hyoshigi wooden clappers
      [2280, 2410].forEach((f, idx) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vel * (idx === 0 ? 0.42 : 0.26), t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);
        o.connect(g);
        g.connect(out);
        o.start(t);
        o.stop(t + 0.055);
      });
      return;
    }
    if (midi === 46) {
      // Orchestral Piatti crash cymbals
      triggerFilteredNoise(ctx, out, noiseBuf, t, 'highpass', 3200, 0.8, 0.008, 0.85, vel * 0.36);
      return;
    }
    if (midi === 41 || midi === 43 || midi === 45 || midi === 47 || midi === 48 || midi === 50) {
      if (midi >= 48) {
        // Taiko wooden rim hit (Ka)
        triggerPitchBody(ctx, out, t, 1180, 820, 0.025, 0.06, vel * 0.52, 'triangle');
        triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 2600, 2.0, 0.002, 0.035, vel * 0.34);
      } else {
        // Shime-Daiko tight high drum
        triggerPitchBody(ctx, out, t, 175, 114, 0.065, 0.32, vel * 0.78, 'sine');
      }
      return;
    }
    if (midi === 51) {
      // Symphonic chime strike
      [523, 1046, 1442].forEach((f, idx) => {
        triggerPitchBody(ctx, out, t, f, f, 0.01, 1.15 / (idx + 1), vel * (0.28 / (idx + 1)), 'sine');
      });
      return;
    }
    // Epic Tam-Tam Gong (49)
    const partials = [92, 138, 207, 311, 468, 690];
    partials.forEach((f, idx) => {
      triggerPitchBody(ctx, out, t, f * 1.02, f * 0.985, 0.5, 2.1, vel * (0.24 / (idx * 0.55 + 1)), idx % 2 === 0 ? 'triangle' : 'sine');
    });
    triggerFilteredNoise(ctx, out, noiseBuf, t, 'bandpass', 1850, 0.7, 0.04, 1.4, vel * 0.22);
    return;
  }

  // ===== Acoustic Drum Kit & Chinese Tanggu =====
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
    if (isTanggu) {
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
    if (isTanggu) {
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
    if (isTanggu) {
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

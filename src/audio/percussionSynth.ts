export type PercussionInstrumentId = 'drum_kit' | 'tanggu' | 'drum_808' | 'latin_percussion';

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

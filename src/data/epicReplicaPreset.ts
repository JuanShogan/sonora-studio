import { NoteEvent, ScoreProject } from '../types/music';

type RawNote = [midi: number, startBeat: number, durationBeats: number, velocity?: number];

function mkNotes(prefix: string, list: RawNote[]): NoteEvent[] {
  return list
    .filter(([, start, dur]) => start >= 0 && dur > 0)
    .sort((a, b) => a[1] - b[1] || b[0] - a[0])
    .map(([midi, startBeat, durationBeats, velocity = 0.8], idx) => ({
      id: `${prefix}_${idx}`,
      midi,
      startBeat: Math.round(startBeat * 1000) / 1000,
      durationBeats: Math.round(durationBeats * 1000) / 1000,
      velocity: Math.max(0.08, Math.min(1, velocity)),
    }));
}

/**
 * Full 60-bar (3:05 @ 78 BPM, D Minor / Phrygian) 10-track Chinese Epic Symphonic Replica
 * Structure (1 bar = 4 beats = 3.077s):
 *  - Bars  1– 8 (  0.0s– 24.6s, Beats   0– 32): War Drums, Giant Gong, Ancient War Horn & Braam Intro
 *  - Bars  9–12 ( 24.6s– 36.9s, Beats  32– 48): Peking Opera Jinghu High-Register Lament Solo
 *  - Bars 13–17 ( 36.9s– 52.3s, Beats  48– 68): Piercing Suona Solo & Deep Abyssal Pause
 *  - Bars 18–25 ( 52.3s– 76.9s, Beats  68–100): Symphonic Low Strings & Brass Theme (Statement I & II)
 *  - Bars 26–29 ( 76.9s– 89.2s, Beats 100–116): Elevated Octave Theme with Phrygian Eb Twist
 *  - Bars 30–33 ( 89.2s–101.5s, Beats 116–132): Driving 16th Staccato Strings, Taiko Roll & Bb Climax Riser
 *  - Bars 34–41 (101.5s–126.2s, Beats 132–164): Drop 1 — Heavy War Drums, Braam Riff (D–F–G) & Staccato Assault
 *  - Bars 42–49 (126.2s–150.8s, Beats 164–196): Drop 2 — Full Symphonic Theme, Epic Choir & Full Brass Climax
 *  - Bars 50–57 (150.8s–175.4s, Beats 196–228): Drop 3 — Piercing Suona Finale, Bb4–C5–A7 Surge & All-Out Percussion
 *  - Bars 58–60 (175.4s–184.6s, Beats 228–240): Final Giant Impact, Gong Resonance & Battlefield Aftermath
 */
export function buildEpicSuonaWarDrumsReplica(): ScoreProject {
  const suona: RawNote[] = [];
  const jinghu: RawNote[] = [];
  const brass: RawNote[] = [];
  const strings: RawNote[] = [];
  const staccato: RawNote[] = [];
  const choir: RawNote[] = [];
  const warHorn: RawNote[] = [];
  const braam: RawNote[] = [];
  const hybridBass: RawNote[] = [];
  const drums: RawNote[] = [];

  // Helper: add chord notes cleanly
  const addChord = (target: RawNote[], midis: number[], beat: number, dur: number, vel: number) => {
    for (const m of midis) target.push([m, beat, dur, vel]);
  };

  // ===========================================================================
  // SECTION 1: BARS 1–8 (Beats 0..32 | 0:00–0:24.6) — WAR DRUMS & HORN INTRO
  // ===========================================================================
  // Deep battlefield war horn drone on D2 / A2 / Eb2 tension
  warHorn.push(
    [38, 0, 8, 0.72],
    [45, 0, 8, 0.45],
    [38, 8, 8, 0.78],
    [39, 14, 2, 0.62], // subtle Phrygian Eb tension
    [38, 16, 8, 0.84],
    [45, 16, 8, 0.56],
    [38, 24, 7.75, 0.9],
    [45, 24, 7.75, 0.65]
  );

  // Cinematic Braam subterranean impacts anchoring the intro bars
  braam.push(
    [38, 0, 3.5, 0.88],
    [38, 8, 3.2, 0.82],
    [38, 16, 3.5, 0.88],
    [38, 24, 3.5, 0.92],
    [38, 30.25, 1.6, 0.86]
  );

  // Exact acoustic-measured war drum pattern across Bars 1..8
  // Bar 1 (0..4): Giant War Drum + Gong at 0, heavy strikes at 0.25, 2.25, 2.75
  drums.push(
    [36, 0, 0.6, 1.0],
    [49, 0, 2.5, 0.86],
    [45, 0.25, 0.35, 0.74],
    [36, 2.25, 0.5, 0.95],
    [38, 2.25, 0.35, 0.78],
    [36, 2.75, 0.5, 0.9],
    [45, 2.75, 0.35, 0.75]
  );
  // Bar 2 (4..8): Spacious reverberant breath with subtle distant tom echo
  drums.push([45, 6.25, 0.4, 0.46], [48, 7.5, 0.3, 0.52]);
  // Bar 3 (8..12): 0.0, 0.25, 0.75, 2.75, 3.00
  drums.push(
    [36, 8, 0.6, 0.94],
    [45, 8.25, 0.35, 0.76],
    [36, 8.75, 0.5, 0.88],
    [38, 8.75, 0.35, 0.74],
    [45, 10.75, 0.35, 0.82],
    [36, 11, 0.6, 0.94],
    [46, 11, 0.9, 0.52]
  );
  // Bar 4 (12..16): Heavy build at 3.25, 3.50 leading into Bar 5
  drums.push(
    [45, 14.5, 0.3, 0.62],
    [36, 15.25, 0.45, 0.92],
    [38, 15.25, 0.35, 0.82],
    [45, 15.5, 0.3, 0.78],
    [48, 15.75, 0.25, 0.74]
  );
  // Bar 5 (16..20): Dense tribal war drums (0.0, 0.25, 0.50, 0.75, 2.75, 3.00)
  drums.push(
    [36, 16, 0.55, 0.98],
    [49, 16, 2.2, 0.74],
    [45, 16.25, 0.25, 0.8],
    [36, 16.5, 0.45, 0.9],
    [38, 16.5, 0.3, 0.82],
    [48, 16.75, 0.25, 0.78],
    [45, 18.75, 0.3, 0.84],
    [36, 19, 0.55, 0.92],
    [38, 19, 0.35, 0.78]
  );
  // Bar 6 (20..24): Accelerating cadence (2.25, 2.50, 2.75, 3.75)
  drums.push(
    [36, 20, 0.5, 0.86],
    [45, 22.25, 0.25, 0.82],
    [48, 22.5, 0.25, 0.78],
    [36, 22.75, 0.45, 0.9],
    [38, 22.75, 0.35, 0.82],
    [36, 23.75, 0.4, 0.92],
    [48, 23.75, 0.25, 0.82]
  );
  // Bar 7 (24..28): Full war-drum roll showcase
  drums.push(
    [36, 24, 0.5, 0.96],
    [45, 24.25, 0.25, 0.82],
    [48, 24.5, 0.25, 0.78],
    [45, 24.75, 0.25, 0.76],
    [45, 26.25, 0.25, 0.82],
    [48, 26.5, 0.25, 0.84],
    [36, 26.75, 0.5, 0.98],
    [38, 26.75, 0.35, 0.88],
    [46, 26.75, 0.8, 0.58],
    [45, 27, 0.3, 0.82]
  );
  // Bar 8 (28..32): Dramatic double impact into Jinghu solo
  drums.push(
    [36, 28, 0.5, 0.84],
    [36, 30.25, 0.5, 0.98],
    [38, 30.25, 0.35, 0.86],
    [36, 30.75, 0.5, 0.94],
    [45, 31.25, 0.25, 0.76],
    [48, 31.5, 0.25, 0.82],
    [36, 31.75, 0.3, 0.88]
  );

  // ===========================================================================
  // SECTION 2: BARS 9–12 (Beats 32..48 | 0:24.6–0:36.9) — JINGHU SOLO
  // Exact tracked melody: D5 grace -> F5 -> E5 -> G5 -> F#5 -> D5 -> C5 -> Bb4 -> A4 lament
  // ===========================================================================
  jinghu.push(
    [74, 32.125, 0.375, 0.84], // D5 pickup slide
    [77, 32.5, 1.65, 0.96],    // F5 piercing cry
    [76, 34.25, 0.95, 0.9],    // E5
    [79, 35.25, 0.95, 0.94],   // G5 soaring peak
    [78, 36.25, 0.9, 0.92],    // F#5 dramatic modal color
    [74, 37.25, 1.35, 0.95],   // D5 resonant landing
    [72, 38.625, 0.625, 0.86], // C5
    [70, 39.25, 0.9, 0.88],    // Bb4
    [69, 40.25, 3.25, 0.92],   // A4 deep vibrato lament
    [73, 43.625, 0.375, 0.76], // C#5 opera ornament
    [69, 44.0, 0.75, 0.82],    // A4
    [70, 44.75, 0.5, 0.74],    // Bb4 sigh
    [69, 45.25, 1.4, 0.78],    // A4
    [71, 46.75, 0.4, 0.68],    // B4 grace
    [69, 47.25, 1.0, 0.72]     // A4 fade into Suona
  );

  // Subtle dark battlefield drone & sparse distant drums under Jinghu
  warHorn.push([38, 32, 8, 0.62], [45, 40, 8, 0.58]);
  drums.push(
    [36, 32, 0.7, 0.92],
    [49, 32, 2.4, 0.72],
    [45, 34.25, 0.35, 0.58],
    [36, 36, 0.6, 0.72],
    [45, 38.5, 0.35, 0.54],
    [36, 40, 0.6, 0.76],
    [48, 43.75, 0.25, 0.52],
    [36, 44, 0.6, 0.66],
    [45, 47.5, 0.35, 0.56]
  );

  // ===========================================================================
  // SECTION 3: BARS 13–17 (Beats 48..68 | 0:36.9–0:52.3) — PIERCING SUONA SOLO
  // Exact tracked melody: D5–A4–D5 -> searing A4/A5 cry -> G4 -> C5–D5–F#4–A4 -> C5–E5–D5–A4–F#4 -> A4 breath
  // ===========================================================================
  suona.push(
    [74, 48.25, 0.75, 0.86],   // D5 opening call
    [69, 49.0, 0.5, 0.82],     // A4
    [66, 49.5, 0.45, 0.78],    // F#4 turn
    [74, 50.0, 0.5, 0.9],      // D5
    [69, 50.5, 1.5, 0.94],     // A4 surging cry
    [81, 52.0, 0.5, 0.88],     // A5 harmonic overblow accent
    [74, 52.5, 0.75, 0.9],     // D5
    [69, 53.25, 0.75, 0.88],   // A4
    [75, 54.0, 0.9, 0.84],     // Eb5 Phrygian bite
    [74, 55.0, 0.5, 0.88],     // D5
    [69, 55.5, 2.5, 0.96],     // A4 sustained wail
    [74, 58.0, 0.5, 0.86],     // D5
    [67, 58.5, 1.5, 0.9],      // G4 yearning drop
    [72, 60.0, 0.5, 0.88],     // C5
    [74, 60.5, 0.6, 0.86],     // D5
    [66, 61.125, 0.45, 0.8],   // F#4
    [69, 61.625, 0.45, 0.84],  // A4
    [72, 62.125, 0.45, 0.88],  // C5
    [76, 62.625, 0.375, 0.86], // E5
    [74, 63.0, 0.45, 0.9],     // D5
    [69, 63.5, 0.65, 0.88],    // A4
    [66, 64.25, 0.5, 0.82],    // F#4
    [69, 64.875, 2.25, 0.76]   // A4 haunting tail before orchestral eruption
  );

  // Atmospheric battlefield tension underneath Suona solo
  warHorn.push([38, 48, 8, 0.58], [45, 56, 8, 0.56], [38, 64, 3.75, 0.68]);
  drums.push(
    [36, 48, 0.65, 0.78],
    [45, 52, 0.45, 0.58],
    [36, 56, 0.65, 0.74],
    [45, 60, 0.45, 0.56],
    [36, 64, 0.65, 0.78],
    [45, 66.5, 0.25, 0.66],
    [48, 66.75, 0.25, 0.72],
    [45, 67, 0.25, 0.78],
    [38, 67.25, 0.25, 0.84],
    [36, 67.5, 0.25, 0.9],
    [38, 67.75, 0.25, 0.94]
  );

  // ===========================================================================
  // HELPER: CORE 4-BAR EPIC THEME (Exact transcribed motif F-E-G-F#-D-C-Bb-A)
  // ===========================================================================
  const emitThemeCycle = (
    startBeat: number,
    variant: 'low1' | 'low2' | 'high3' | 'climax1' | 'climax2' | 'finale1'
  ) => {
    const isHigh = variant === 'high3' || variant === 'climax1' || variant === 'climax2' || variant === 'finale1';
    const isClimax = variant === 'climax1' || variant === 'climax2' || variant === 'finale1';
    const velBase = isClimax ? 0.94 : variant === 'high3' ? 0.88 : 0.82;
    const b = startBeat;

    // --- Melody Notes across 4 bars (16 beats) ---
    const melMain: [number, number, number, number][] = [
      // Bar +0: F -> E -> G
      [65, 0.5, 1.85, velBase],         // F4
      [64, 2.5, 0.95, velBase * 0.95],  // E4
      [67, 3.5, 0.95, velBase * 1.02],  // G4 (anticipates barline)
      // Bar +1: F# -> D -> C (or Eb in high3!) -> Bb
      [66, 4.5, 0.95, velBase],         // F#4
      [62, 5.5, 0.95, velBase * 0.96],  // D4
      [variant === 'high3' ? 63 : 60, 6.5, 0.95, velBase * 0.95], // C4 (Eb4 Phrygian twist in Bar 27!)
      [58, 7.5, 0.95, velBase * 0.98],  // Bb3
    ];

    if (variant === 'low1') {
      // Bar 20–21: E4 dramatic suspended tension -> D4 -> A3
      melMain.push(
        [62, 8.5, 0.5, velBase * 0.9],
        [64, 9.0, 2.9, velBase * 0.96],
        [64, 12.0, 2.5, velBase * 0.88],
        [62, 14.5, 0.75, velBase * 0.84],
        [57, 15.25, 0.75, velBase * 0.82]
      );
    } else if (variant === 'low2') {
      // Bar 24–25: Noble A3/A4 resolution -> F# major radiant lift
      melMain.push(
        [62, 8.5, 0.5, velBase * 0.92],
        [69, 9.0, 3.4, velBase * 0.98],
        [66, 13.0, 2.4, velBase * 0.94],
        [69, 15.5, 0.5, velBase * 0.88]
      );
    } else if (variant === 'high3') {
      // Bar 28–29: D4 -> A4 -> Bb4 -> G4 leading into tension riser
      melMain.push(
        [62, 8.5, 1.8, velBase * 0.96],
        [69, 10.5, 1.9, velBase * 0.98],
        [70, 12.5, 1.9, velBase * 0.96],
        [67, 14.5, 1.5, velBase * 0.94]
      );
    } else if (variant === 'finale1') {
      // Bar 52–53: Soaring A4 -> C5 -> Eb5 -> G5 surge
      melMain.push(
        [69, 8.5, 3.4, velBase],
        [69, 12.0, 0.9, velBase * 0.96],
        [72, 13.0, 1.0, velBase],
        [75, 14.0, 0.9, velBase],
        [77, 15.0, 0.45, velBase],
        [79, 15.5, 0.5, velBase]
      );
    } else {
      // climax1 / climax2 (Bars 44–45, 48–49): Monumental sustained A4/A5 + E5 power
      melMain.push(
        [69, 8.5, 3.4, velBase],
        [69, 12.0, 2.0, velBase * 0.98],
        [76, 14.0, 1.9, velBase]
      );
    }

    for (const [m, off, d, v] of melMain) {
      brass.push([m, b + off, d, v]);
      // Strings double low octave in Statement I/II and add soaring upper octave in high/climax sections
      strings.push([m - (isHigh ? 0 : 12), b + off, d + 0.1, v * 0.9]);
      if (isHigh) {
        strings.push([m + 12, b + off, d + 0.1, v * (isClimax ? 0.92 : 0.82)]);
      }
      if (isClimax) {
        brass.push([m + 12, b + off, d, v * 0.72]);
      }
      if (variant === 'finale1') {
        suona.push([m + 12, b + off, d, Math.min(1, v * 0.96)]);
      }
    }

    // --- Bass & Harmonic Foundation across the 4 bars ---
    const bassProg: [number, number, number][] =
      variant === 'high3'
        ? [
            [38, 0, 3.5], [43, 3.5, 1.0],
            [42, 4.5, 1.0], [38, 5.5, 1.0], [39, 6.5, 1.0], [34, 7.5, 1.0],
            [38, 8.5, 3.5], [34, 12.0, 2.5], [43, 14.5, 1.5],
          ]
        : [
            [38, 0, 1.5], [41, 1.5, 1.0], [45, 2.5, 1.0], [43, 3.5, 1.0],
            [42, 4.5, 1.0], [38, 5.5, 1.0], [36, 6.5, 1.0], [34, 7.5, 1.0],
            [38, 8.5, 3.5], [45, 12.0, 2.5], [variant === 'low2' ? 42 : 45, 14.5, 1.5],
          ];

    for (const [bm, off, d] of bassProg) {
      if (isClimax) {
        // Driving 8th-note industrial epic bass pulses
        const steps = Math.max(1, Math.round(d * 2));
        for (let s = 0; s < steps; s++) {
          hybridBass.push([bm, b + off + s * 0.5, 0.42, s === 0 ? 0.94 : 0.78]);
        }
      } else {
        hybridBass.push([bm, b + off, d, variant === 'high3' ? 0.84 : 0.76]);
      }
    }

    // Braam downbeat punctuation
    braam.push(
      [38, b, 2.4, isClimax ? 0.96 : 0.82],
      [34, b + 7.5, 1.2, isClimax ? 0.9 : 0.72],
      [38, b + 8.5, 2.4, isClimax ? 0.94 : 0.78]
    );

    // Epic Choir chords (light in high3, massive in climax & finale)
    if (variant === 'high3' || isClimax) {
      const cVel = isClimax ? 0.88 : 0.56;
      addChord(choir, [50, 57, 62, 65], b, 3.5, cVel);       // Dm
      addChord(choir, [55, 58, 62, 67], b + 3.5, 1.0, cVel); // Gm
      addChord(choir, [50, 54, 57, 62], b + 4.5, 2.0, cVel); // D
      addChord(choir, variant === 'high3' ? [51, 55, 58, 63] : [48, 55, 60, 64], b + 6.5, 1.0, cVel);
      addChord(choir, [46, 53, 58, 62], b + 7.5, 1.0, cVel); // Bb
      addChord(choir, [45, 52, 57, 64], b + 8.5, 7.2, cVel * 1.04); // A5 epic power
    }

    // Driving Staccato Strings ostinato
    const staccStep = isClimax ? 0.25 : 0.5;
    const totalSteps = Math.round(16 / staccStep);
    for (let s = 0; s < totalSteps; s++) {
      const off = s * staccStep;
      const root =
        off < 3.5 ? 50 : off < 4.5 ? 55 : off < 6.5 ? 50 : off < 7.5 ? (variant === 'high3' ? 51 : 48) : off < 8.5 ? 46 : off < 12 ? 50 : 45;
      const patternPitch = s % 4 === 0 ? root : s % 4 === 2 ? root + 7 : root + 12;
      staccato.push([
        patternPitch,
        b + off,
        staccStep * 0.72,
        (s % 4 === 0 ? 0.82 : 0.62) * (isClimax ? 1.05 : 0.78),
      ]);
    }

    // War Drums across the 4-bar cycle
    for (let barIdx = 0; barIdx < 4; barIdx++) {
      const bb = b + barIdx * 4;
      if (isClimax) {
        // All-out cinematic war drum assault + gong + anvils
        drums.push(
          [36, bb, 0.5, 1.0],
          [38, bb + 0.5, 0.3, 0.84],
          [45, bb + 0.75, 0.25, 0.82],
          [36, bb + 1.0, 0.45, 0.94],
          [38, bb + 1.5, 0.35, 0.9],
          [51, bb + 1.5, 0.4, 0.76], // Epic Anvil accent
          [48, bb + 1.75, 0.25, 0.84],
          [36, bb + 2.0, 0.5, 0.96],
          [45, bb + 2.25, 0.25, 0.8],
          [38, bb + 2.5, 0.35, 0.92],
          [36, bb + 2.75, 0.35, 0.88],
          [36, bb + 3.0, 0.45, 0.96],
          [51, bb + 3.0, 0.4, 0.78],
          [45, bb + 3.25, 0.25, 0.86],
          [38, bb + 3.5, 0.3, 0.94],
          [48, bb + 3.75, 0.25, 0.88]
        );
        if (barIdx === 0) {
          drums.push([49, bb, 2.5, 0.92], [46, bb, 1.0, 0.72]);
        } else if (barIdx === 2) {
          drums.push([46, bb, 1.0, 0.68]);
        }
      } else {
        // Stately marching orchestral war drums
        drums.push(
          [36, bb, 0.55, 0.92],
          [45, bb + 0.5, 0.3, 0.68],
          [38, bb + 1.5, 0.35, 0.76],
          [36, bb + 2.0, 0.5, 0.86],
          [45, bb + 2.75, 0.3, 0.74],
          [36, bb + 3.0, 0.45, 0.88],
          [48, bb + 3.5, 0.25, 0.72],
          [45, bb + 3.75, 0.25, 0.74]
        );
        if (barIdx === 0) drums.push([49, bb, 2.2, 0.78]);
      }
    }
  };

  // ===========================================================================
  // SECTION 4: BARS 18–29 (Beats 68..116 | 0:52.3–1:29.2) — SYMPHONIC THEME x3
  // ===========================================================================
  emitThemeCycle(68, 'low1');  // Bars 18–21 (52.3s–64.6s)
  emitThemeCycle(84, 'low2');  // Bars 22–25 (64.6s–76.9s)
  emitThemeCycle(100, 'high3'); // Bars 26–29 (76.9s–89.2s)

  // ===========================================================================
  // SECTION 5: BARS 30–33 (Beats 116..132 | 1:29.2–1:41.5) — CRESCENDO RISER
  // Tightening 16th staccato strings, war drum roll, rising brass & Bb climax push
  // ===========================================================================
  for (let i = 0; i < 64; i++) {
    const beat = 116 + i * 0.25;
    const progress = i / 63; // 0..1 crescendo
    const vel = 0.52 + progress * 0.46;
    // D3–D4 ostinato climbing into E4 and Bb3–D4–F4 at Bar 33
    const baseMidi = i < 48 ? 50 : i < 56 ? 52 : 58;
    const stepNote = i % 4 === 0 ? baseMidi : i % 4 === 2 ? baseMidi + 7 : baseMidi + 12;
    staccato.push([stepNote, beat, 0.19, vel]);
    if (i % 2 === 0) {
      hybridBass.push([i < 56 ? 38 : 34, beat, 0.42, 0.62 + progress * 0.36]);
    }
    // Accelerating war drum roll from Bar 31 onward
    if (i >= 16) {
      const drumMidi = i % 4 === 0 ? 36 : i % 2 === 0 ? 45 : 48;
      drums.push([drumMidi, beat, 0.22, 0.54 + progress * 0.46]);
    }
  }
  // Rising cinematic brass & strings tension chords
  brass.push(
    [62, 116, 4, 0.7],
    [62, 120, 3, 0.78],
    [58, 123, 1, 0.82],
    [62, 124, 3, 0.86],
    [60, 127, 1, 0.88],
    [64, 128.5, 1.4, 0.94],
    [65, 130, 1.9, 0.98]
  );
  addChord(strings, [50, 57, 62], 116, 8, 0.72);
  addChord(strings, [50, 57, 62, 69], 124, 5.5, 0.86);
  addChord(strings, [58, 62, 65, 70], 130, 1.9, 0.96);
  addChord(choir, [58, 62, 65, 70], 130, 1.9, 0.9);
  braam.push([38, 116, 3, 0.76], [38, 124, 3, 0.86], [34, 130, 1.9, 0.96]);
  drums.push(
    [36, 130, 0.5, 0.98],
    [38, 130.5, 0.35, 0.95],
    [36, 131, 0.4, 1.0],
    [38, 131.25, 0.25, 0.96],
    [45, 131.5, 0.25, 0.98],
    [46, 131.75, 0.4, 0.92]
  );

  // ===========================================================================
  // SECTION 6: BARS 34–41 (Beats 132..164 | 1:41.5–2:06.2) — DROP 1 RIFF
  // 2-bar ferocious war-drum + Braam + hybrid bass riff repeated x4 (D–A–D–Eb -> F -> G!)
  // ===========================================================================
  for (let rep = 0; rep < 4; rep++) {
    const rb = 132 + rep * 8;
    const isLast = rep === 3;

    // Bar +0 of riff: Ferocious syncopated D–A–D–D–Eb stabs
    braam.push(
      [38, rb, 1.2, 1.0],
      [38, rb + 1.5, 0.85, 0.96],
      [38, rb + 2.5, 0.9, 0.98],
      [39, rb + 3.5, 0.45, 0.92]
    );
    brass.push(
      [50, rb, 0.9, 0.96], [57, rb, 0.9, 0.92],
      [62, rb + 0.5, 0.5, 0.94],
      [50, rb + 1.5, 0.75, 0.94], [62, rb + 1.5, 0.75, 0.9],
      [57, rb + 2.5, 0.75, 0.96], [62, rb + 2.5, 0.75, 0.92],
      [63, rb + 3.5, 0.45, 0.9]
    );

    // Bar +1 of riff: F2/F4 (beat +6.0) -> G2/G4 (beat +7.5) signature power push (or Eb -> A7 buildup on Bar 41!)
    if (!isLast) {
      braam.push(
        [38, rb + 4.0, 1.4, 0.94],
        [41, rb + 6.0, 1.35, 1.0],  // F2 giant impact
        [43, rb + 7.5, 0.5, 0.98]   // G2 punch into next cycle
      );
      brass.push(
        [62, rb + 4.0, 0.9, 0.92],
        [63, rb + 5.0, 0.75, 0.9],
        [65, rb + 6.0, 1.35, 0.98], [60, rb + 6.0, 1.35, 0.9], // F4 + C4
        [67, rb + 7.5, 0.5, 1.0], [62, rb + 7.5, 0.5, 0.92]    // G4 + D4
      );
    } else {
      // Bar 41: D -> Eb -> Monumental A power buildup into Drop 2!
      braam.push(
        [38, rb + 4.0, 0.9, 0.96],
        [39, rb + 5.0, 0.9, 0.96],
        [45, rb + 6.0, 1.9, 1.0]
      );
      brass.push(
        [63, rb + 4.0, 0.9, 0.94],
        [66, rb + 4.5, 0.5, 0.92],
        [69, rb + 6.0, 1.9, 1.0],
        [64, rb + 6.0, 1.9, 0.94],
        [76, rb + 6.5, 1.4, 0.96]
      );
      addChord(choir, [45, 52, 57, 64, 69], rb + 6.0, 1.9, 0.92);
    }

    // Relentless 16th-note staccato strings + hybrid bass + war drums across all 8 beats
    for (let s = 0; s < 32; s++) {
      const off = s * 0.25;
      const curRoot =
        off < 3.5 ? 38 : off < 4.0 ? 39 : off < 6.0 ? 38 : isLast ? 45 : off < 7.5 ? 41 : 43;
      if (s % 2 === 0) {
        hybridBass.push([curRoot, rb + off, 0.42, s % 4 === 0 ? 0.98 : 0.84]);
      }
      staccato.push([
        curRoot + 12 + (s % 4 === 0 ? 0 : s % 4 === 2 ? 7 : 12),
        rb + off,
        0.19,
        s % 4 === 0 ? 0.9 : 0.72,
      ]);
    }

    // Acoustic-measured Drop 1 war drum groove (2 bars)
    for (let bIdx = 0; bIdx < 2; bIdx++) {
      const db = rb + bIdx * 4;
      drums.push(
        [36, db, 0.5, 1.0],
        [45, db + 0.25, 0.25, 0.84],
        [36, db + 0.5, 0.4, 0.94],
        [38, db + 0.5, 0.3, 0.86],
        [48, db + 0.75, 0.25, 0.82],
        [36, db + 1.0, 0.45, 0.94],
        [38, db + 1.5, 0.35, 0.92],
        [51, db + 1.5, 0.4, 0.82], // Epic Anvil
        [45, db + 1.75, 0.25, 0.84],
        [36, db + 2.0, 0.5, 0.98],
        [45, db + 2.25, 0.25, 0.8],
        [38, db + 2.5, 0.35, 0.92],
        [36, db + 2.75, 0.35, 0.9],
        [36, db + 3.0, 0.45, 0.96],
        [51, db + 3.0, 0.4, 0.82],
        [48, db + 3.25, 0.25, 0.84],
        [38, db + 3.5, 0.3, 0.96],
        [45, db + 3.75, 0.25, 0.88]
      );
      if (bIdx === 0) drums.push([49, db, 2.2, 0.88], [46, db, 0.9, 0.72]);
      if (bIdx === 1) drums.push([46, db + 2.0, 1.0, 0.78]);
    }
  }

  // ===========================================================================
  // SECTION 7: BARS 42–49 (Beats 164..196 | 2:06.2–2:30.8) — DROP 2 FULL CLIMAX
  // ===========================================================================
  emitThemeCycle(164, 'climax1'); // Bars 42–45 (126.2s–138.5s)
  emitThemeCycle(180, 'climax2'); // Bars 46–49 (138.5s–150.8s)

  // ===========================================================================
  // SECTION 8: BARS 50–57 (Beats 196..228 | 2:30.8–2:55.4) — DROP 3 FINALE
  // ===========================================================================
  emitThemeCycle(196, 'finale1'); // Bars 50–53 (150.8s–163.1s): Suona erupts over full orchestra!

  // Bars 54–57 (Beats 212..228 | 2:43.1–2:55.4): Ultimate Harmonic Ascension!
  // Exact tracked finale melody: F4/F5 -> Bb4/Bb5 surge -> Eb5–F#4–F4–C5–G4 -> A4 -> Bb4 -> C5 -> A7!
  const finaleLead: [number, number, number, number][] = [
    [65, 212.5, 1.9, 0.98],   // F4 (Bar 54)
    [70, 214.5, 1.45, 1.0],   // Bb4 soaring leap!
    [63, 216.0, 0.45, 0.94],  // Eb4 (Bar 55)
    [66, 216.5, 0.5, 0.96],   // F#4
    [65, 217.0, 1.35, 0.96],  // F4
    [72, 218.5, 0.9, 0.98],   // C5
    [70, 219.5, 0.5, 0.96],   // Bb4
    [69, 220.5, 1.9, 1.0],    // A4 (Bar 56)
    [70, 222.5, 1.9, 1.0],    // Bb4 climbing!
    [72, 224.5, 1.9, 1.0],    // C5 (Bar 57)
    [73, 226.5, 1.4, 1.0],    // C#5 leading tone scream into Dm!
  ];
  for (const [m, beat, d, v] of finaleLead) {
    brass.push([m, beat, d, v], [m + 12, beat, d, v * 0.84]);
    strings.push([m, beat, d + 0.1, v * 0.92], [m + 12, beat, d + 0.1, v * 0.96]);
    suona.push([m + 12, beat, d, Math.min(1, v)]);
    if (beat >= 220) {
      jinghu.push([m + 12, beat, d, 0.88]);
    }
  }

  // Finale Choir monumental chords (Bars 54–57)
  addChord(choir, [50, 57, 62, 65], 212, 2.5, 0.94);     // Dm
  addChord(choir, [46, 53, 58, 62, 70], 214.5, 1.5, 0.98); // Bb
  addChord(choir, [50, 57, 62, 65], 216, 2.5, 0.94);     // Dm
  addChord(choir, [48, 55, 60, 67], 218.5, 1.5, 0.96);   // C
  addChord(choir, [45, 52, 57, 64, 69], 220, 2.5, 0.98); // A
  addChord(choir, [46, 53, 58, 65, 70], 222.5, 2.0, 1.0); // Bb
  addChord(choir, [48, 55, 60, 67, 72], 224.5, 2.0, 1.0); // C
  addChord(choir, [45, 52, 57, 61, 67, 73], 226.5, 1.5, 1.0); // A7 ultimate tension

  // Finale Braam, Hybrid Bass, Staccato & Full War Drum Frenzy (Bars 54–57)
  braam.push(
    [38, 212, 2.4, 0.98],
    [34, 214.5, 1.4, 0.98],
    [38, 216, 2.4, 0.98],
    [36, 218.5, 1.4, 0.96],
    [45, 220, 2.4, 1.0],
    [34, 222.5, 2.0, 1.0],
    [36, 224.5, 2.0, 1.0],
    [45, 226.5, 1.5, 1.0]
  );

  for (let i = 0; i < 64; i++) {
    const beat = 212 + i * 0.25;
    const root =
      beat < 214.5 ? 38 : beat < 216 ? 34 : beat < 218.5 ? 38 : beat < 220 ? 36 : beat < 222.5 ? 45 : beat < 224.5 ? 34 : beat < 226.5 ? 36 : 45;
    staccato.push([root + 12 + (i % 4 === 0 ? 0 : i % 4 === 2 ? 7 : 12), beat, 0.19, 0.94]);
    if (i % 2 === 0) {
      hybridBass.push([root, beat, 0.42, 0.98]);
    }
    // Bar 57 final measure full 16th-note drum & anvil crescendo into Bar 58 impact!
    if (beat >= 224) {
      drums.push([i % 2 === 0 ? 36 : 38, beat, 0.25, 0.92 + ((beat - 224) / 4) * 0.08]);
      if (i % 4 === 0) drums.push([51, beat, 0.35, 0.88]);
    }
  }
  for (let barIdx = 0; barIdx < 3; barIdx++) {
    const db = 212 + barIdx * 4;
    drums.push(
      [36, db, 0.5, 1.0],
      [49, db, 2.4, 0.94],
      [46, db, 1.0, 0.78],
      [38, db + 0.5, 0.3, 0.9],
      [45, db + 0.75, 0.25, 0.86],
      [36, db + 1.0, 0.45, 0.96],
      [38, db + 1.5, 0.35, 0.94],
      [51, db + 1.5, 0.4, 0.86],
      [48, db + 1.75, 0.25, 0.86],
      [36, db + 2.0, 0.5, 1.0],
      [45, db + 2.25, 0.25, 0.84],
      [38, db + 2.5, 0.35, 0.96],
      [36, db + 2.75, 0.35, 0.92],
      [36, db + 3.0, 0.45, 0.98],
      [51, db + 3.0, 0.4, 0.88],
      [45, db + 3.25, 0.25, 0.88],
      [38, db + 3.5, 0.3, 0.98],
      [48, db + 3.75, 0.25, 0.92]
    );
  }

  // ===========================================================================
  // SECTION 9: BARS 58–60 (Beats 228..240 | 2:55.4–3:04.6) — FINAL IMPACT & TAIL
  // ===========================================================================
  suona.push([74, 228, 1.6, 1.0]);
  jinghu.push([74, 228, 1.4, 0.9]);
  addChord(brass, [50, 57, 62, 65, 74], 228, 2.0, 1.0);
  addChord(strings, [38, 50, 57, 62, 65, 74], 228, 4.5, 0.94);
  addChord(choir, [50, 57, 62, 65, 74], 228, 3.2, 0.96);
  braam.push([38, 228, 3.6, 1.0]);
  hybridBass.push([38, 228, 2.4, 1.0]);
  warHorn.push([38, 228, 8.5, 0.72], [45, 229, 7.5, 0.42]);
  drums.push(
    [36, 228, 1.0, 1.0],
    [38, 228, 0.6, 1.0],
    [49, 228, 3.5, 1.0], // Massive final gong reverberating across the aftermath
    [46, 228, 1.8, 0.92],
    [51, 228, 0.9, 0.9]
  );

  return {
    id: 'preset-epic-chinese-war',
    title: '破阵苍穹 · 国风史诗交响复刻',
    subtitle: 'D 小调 78 BPM 全编 10 轨原曲复刻（战鼓大锣 / 戏曲京胡 / 唢呐 / 史诗铜管 Braam / 弦乐 / 大合唱）',
    bpm: 78,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 2, mode: 'minor' },
    mastering: {
      eqBands: [
        { hz: 63, gainDb: 3.6, q: 0.9 },
        { hz: 125, gainDb: 2.4, q: 1.0 },
        { hz: 350, gainDb: 0.8, q: 1.0 },
        { hz: 1400, gainDb: -1.2, q: 1.1 },
        { hz: 3100, gainDb: 1.0, q: 1.2 },
        { hz: 7500, gainDb: -3.2, q: 0.85 },
      ],
      lowCutHz: 28,
      width: 1.24,
      loudnessCurveDb: [
        -3.5, -6, -7.5, -4.5, -3.5, -4.5, -5.5, -4.5, // Intro war drums
        -6.5, -6, -7.5, -8.5, -7.5, -6.5, -7.5, -8.5, -9.5, // Jinghu & Suona solos
        -3.5, -3.5, -2.5, -3.5, -3.5, -2.5, -2.5, -3.5, // Theme I & II
        -2.5, -2.5, -3.5, -3.5, -2.5, -1.5, -0.5, 0.5, // Theme III & Riser
        1.5, 1.2, 1.5, 1.2, 1.5, 1.2, 1.5, 1.8, // Drop 1
        2.2, 2.2, 2.2, 2.4, 2.4, 2.4, 2.4, 2.6, // Drop 2
        2.8, 2.8, 2.8, 3.0, 3.0, 3.2, 3.4, 3.6, // Drop 3 Finale
        2.0, -5, -12, -18, // Final impact & fadeout
      ],
      loudnessHopSec: 3.077,
      loudnessDepth: 0.65,
      outputGainDb: 1.5,
      limiterCeilingDb: -0.6,
      source: 'measured',
    },
    tracks: [
      {
        id: 'ew_suona',
        name: '苍穹唢呐 · 破空主奏',
        instrument: 'suona',
        color: '#ef4444',
        volume: 0.86,
        pan: 0.05,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ews', suona),
      },
      {
        id: 'ew_jinghu',
        name: '戏曲京胡 · 悲鸣独奏',
        instrument: 'jinghu',
        color: '#f97316',
        volume: 0.84,
        pan: -0.08,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewj', jinghu),
      },
      {
        id: 'ew_brass',
        name: '交响铜管群 · 史诗主题',
        instrument: 'brass_section',
        color: '#d97706',
        volume: 0.86,
        pan: -0.14,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewb', brass),
      },
      {
        id: 'ew_strings',
        name: '交响弦乐群 · 宏大齐奏',
        instrument: 'string_ensemble',
        color: '#16a34a',
        volume: 0.82,
        pan: 0.16,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewst', strings),
      },
      {
        id: 'ew_staccato',
        name: '顿弓断奏弦乐 · 冲锋驱动',
        instrument: 'staccato_strings',
        color: '#0d9488',
        volume: 0.72,
        pan: -0.22,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewsp', staccato),
      },
      {
        id: 'ew_choir',
        name: '史诗战歌大合唱',
        instrument: 'epic_choir',
        color: '#9333ea',
        volume: 0.78,
        pan: 0.08,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewc', choir),
      },
      {
        id: 'ew_horn',
        name: '远古战角 · 深渊长鸣',
        instrument: 'war_horn',
        color: '#92400e',
        volume: 0.76,
        pan: -0.18,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewh', warHorn),
      },
      {
        id: 'ew_braam',
        name: '史诗铜管重击 Braam',
        instrument: 'cinematic_braam',
        color: '#7f1d1d',
        volume: 0.84,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewbr', braam),
      },
      {
        id: 'ew_bass',
        name: '史诗工业重低音',
        instrument: 'hybrid_epic_bass',
        color: '#18181b',
        volume: 0.8,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewhb', hybridBass),
      },
      {
        id: 'ew_drums',
        name: '国风史诗战鼓大锣',
        instrument: 'chinese_war_drums',
        color: '#b91c1c',
        volume: 0.94,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('ewd', drums),
      },
    ],
  };
}

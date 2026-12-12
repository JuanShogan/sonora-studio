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
      velocity: Math.max(0.06, Math.min(1, velocity)),
    }));
}

/**
 * Full 60-bar (3:05 @ 78 BPM, D Minor / Phrygian) 11-track Call of Duty: Modern Warfare 4 Main Theme Replica
 * Carefully sculpted against acoustic analysis + A/B listening of all 5 sections:
 *  - Bars  1– 8 (  0.0s– 24.6s): Sparse cavernous war drums + dark desolate wind bed (wide dramatic silence)
 *  - Bars  9–12 ( 24.6s– 36.9s): Haunting 7-note high vocal/kamancheh lament -> empty valley drum echo (32.5s–36.9s)
 *  - Bars 13–17 ( 36.9s– 52.3s): Low D+A drone + 4 slow desolate Middle Eastern reed swells
 *  - Bars 18–29 ( 52.3s– 89.2s): Lush legato symphonic cello/strings + warm French horns theme (3 statements, zero noisy synths)
 *  - Bars 30–33 ( 89.2s–101.5s): Taut dark low-string chug + rising industrial crescendo to Bb peak
 *  - Bars 34–41 (101.5s–126.2s): Drop 1 — Clean ferocious industrial war drums + distorted electric cello/Braam D-Eb-D-F-G riff
 *  - Bars 42–49 (126.2s–150.8s): Drop 2 — Full orchestral theme, dark symphonic choir, heavy brass & relentless war drums
 *  - Bars 50–57 (150.8s–175.4s): Drop 3 — Soaring Mizmar & Kamancheh climax + Bb4–C5–A7 surge
 *  - Bars 58–60 (175.4s–185.0s): Nuclear sub impact + 9 seconds of desolate metallic aftermath fadeout
 */
export function buildEpicSuonaWarDrumsReplica(): ScoreProject {
  const kamancheh: RawNote[] = [];
  const mizmar: RawNote[] = [];
  const electricCello: RawNote[] = [];
  const brass: RawNote[] = [];
  const strings: RawNote[] = [];
  const staccato: RawNote[] = [];
  const darkAmbience: RawNote[] = [];
  const choir: RawNote[] = [];
  const braam: RawNote[] = [];
  const hybridBass: RawNote[] = [];
  const drums: RawNote[] = [];

  const addChord = (target: RawNote[], midis: number[], beat: number, dur: number, vel: number) => {
    for (const m of midis) target.push([m, beat, dur, vel]);
  };

  // ===========================================================================
  // SECTION 1: BARS 1–8 (Beats 0..32 | 0:00–0:24.6) — SPARSE CAVERNOUS WAR DRUMS
  // Exact timestamps from acoustic onset map: spacious, desolate, zero synth clutter
  // ===========================================================================
  darkAmbience.push(
    [38, 0.2, 11.5, 0.44],
    [38, 12.0, 12.0, 0.5],
    [38, 24.0, 8.0, 0.54]
  );

  // Subtle subterranean Braam resonance only on the biggest opening booms
  braam.push([38, 0, 2.2, 0.56], [38, 16, 2.2, 0.58]);

  // Exact acoustic-mapped sparse giant drum hits across Bars 1..8
  drums.push(
    // Bar 1 (0..4): Giant double-boom ... pause ... double-boom -> Bar 2 wide echoing silence!
    [36, 0.0, 1.0, 1.0],
    [49, 0.0, 2.5, 0.78],
    [36, 0.5, 0.9, 0.92],
    [36, 2.15, 0.9, 0.88],
    [45, 2.15, 0.5, 0.68],
    [36, 2.65, 1.0, 0.92],
    // Bar 2 (4..8): Pure reverberant desolation (only distant wind)
    // Bar 3 (8..12): Returns at 6.2s with commanding heavy strikes
    [36, 8.0, 0.9, 0.95],
    [45, 8.0, 0.5, 0.72],
    [36, 8.65, 0.9, 0.9],
    [36, 10.35, 0.8, 0.86],
    [36, 10.75, 0.8, 0.9],
    [38, 10.75, 0.4, 0.62],
    [36, 11.05, 0.8, 0.82],
    // Bar 4 (12..16): Pickup cadence into Bar 5
    [45, 14.15, 0.45, 0.76],
    [36, 14.4, 0.7, 0.78],
    [36, 15.2, 0.8, 0.94],
    [45, 15.65, 0.45, 0.8],
    // Bar 5 (16..20): Deep tribal march pulse
    [36, 16.0, 0.9, 0.98],
    [49, 16.0, 2.0, 0.68],
    [36, 16.85, 0.8, 0.84],
    [36, 18.1, 0.8, 0.92],
    [36, 18.75, 0.8, 0.86],
    [45, 18.75, 0.45, 0.74],
    // Bar 6–7 (20..28): Rising double-strikes
    [36, 22.2, 0.8, 0.96],
    [45, 22.65, 0.45, 0.84],
    [36, 22.85, 0.8, 0.9],
    [45, 23.15, 0.45, 0.78],
    [36, 23.7, 0.8, 0.9],
    [38, 23.7, 0.4, 0.64],
    [36, 24.2, 0.8, 0.88],
    [36, 24.95, 0.8, 0.86],
    [45, 26.25, 0.5, 0.76],
    // Bar 8 (28..32): Dramatic final twin-boom before lament enters at 24.7s
    [36, 30.15, 0.8, 0.96],
    [38, 30.15, 0.4, 0.68],
    [36, 30.65, 0.9, 0.94],
    [45, 30.65, 0.5, 0.76]
  );

  // ===========================================================================
  // SECTION 2: BARS 9–12 (Beats 32..48 | 0:24.6–0:36.9) — HAUNTING 7-NOTE LAMENT
  // Clean, spacious, heart-wrenching high lament (24.8s..32.0s), then valley drum echo (32.5s..36.9s)
  // ===========================================================================
  kamancheh.push(
    [74, 32.15, 0.35, 0.62], // D5 gentle slide-in
    [77, 32.5, 1.65, 0.94],  // F5 piercing desolate cry
    [76, 34.15, 1.05, 0.88], // E5 sigh down
    [79, 35.25, 0.92, 0.92], // G5 soaring cry
    [78, 36.18, 1.0, 0.88],  // F#5 dramatic half-step fall
    [74, 37.22, 1.28, 0.9],  // D5
    [72, 38.52, 0.72, 0.84], // C5
    [70, 39.26, 1.02, 0.86], // Bb4
    [69, 40.3, 1.85, 0.74]   // A4 fading gently into valley silence (32.4s..36.9s stays completely open!)
  );

  darkAmbience.push([38, 32.0, 15.8, 0.46]);
  drums.push(
    [36, 32.0, 1.0, 0.92],
    [49, 32.0, 2.2, 0.62],
    [36, 32.65, 0.8, 0.76],
    [36, 38.5, 0.9, 0.7],
    [36, 42.5, 0.9, 0.74],
    [45, 43.0, 0.5, 0.56],
    [36, 46.2, 0.9, 0.72]
  );

  // ===========================================================================
  // SECTION 3: BARS 13–17 (Beats 48..68 | 0:36.9–0:52.3) — DESOLATE REED & DRONE
  // Continuous warm D3+A3 drone underneath ONLY 5 slow, haunting sustained Middle Eastern reed notes
  // ===========================================================================
  darkAmbience.push(
    [50, 48.0, 19.2, 0.48], // D3 hurdy-gurdy / duduk drone
    [57, 48.0, 19.2, 0.36], // A3 fifth drone
    [38, 48.0, 19.2, 0.48]  // D2 deep foundation
  );
  mizmar.push(
    [62, 48.35, 1.9, 0.72],  // D4 emerging gently
    [69, 50.4, 7.6, 0.86],   // A4 long desolate 6-second desert cry
    [67, 58.35, 1.9, 0.8],   // G4 mournful step down
    [74, 60.4, 1.6, 0.78],   // D5 brief cry
    [69, 62.1, 4.4, 0.72]    // A4 dissolving into quiet breath before 52.3s orchestral entry
  );
  drums.push(
    [36, 48.0, 0.9, 0.76],
    [36, 56.0, 0.9, 0.68],
    [36, 64.0, 0.9, 0.72],
    [45, 67.25, 0.4, 0.68],
    [36, 67.65, 0.4, 0.82]
  );

  // ===========================================================================
  // HELPER: CORE 4-BAR MODERN WARFARE SYMPHONIC THEME
  // ===========================================================================
  const emitThemeCycle = (
    startBeat: number,
    variant: 'stmt1' | 'stmt2' | 'stmt3' | 'climax1' | 'climax2' | 'finale1'
  ) => {
    const isClimax = variant === 'climax1' || variant === 'climax2' || variant === 'finale1';
    const hasHighViolins = variant === 'stmt3' || isClimax;
    const vMain = isClimax ? 0.94 : variant === 'stmt3' ? 0.88 : variant === 'stmt2' ? 0.84 : 0.78;
    const b = startBeat;

    // 7-note iconic main motif (legato slight 0.08-beat overlap so strings sing continuously!)
    const motif: [number, number, number, number][] = [
      [65, 0.4, 2.08, vMain],         // F (long noble opening)
      [64, 2.45, 1.05, vMain * 0.94], // E
      [67, 3.45, 1.08, vMain * 1.0],  // G
      [66, 4.48, 1.04, vMain * 0.96], // F# (signature MW4 chromatic lift!)
      [62, 5.48, 1.04, vMain * 0.95], // D
      [variant === 'stmt3' ? 63 : 60, 6.48, 1.04, vMain * 0.93], // C (Eb Phrygian turn on Statement 3!)
      [58, 7.48, 1.08, vMain * 0.96], // Bb
    ];

    // Phrase cadence across Bars +2..+3 (Beats +8.5..+16) — warm lush orchestral resolutions!
    const tail: [number, number, number, number][] = [];
    if (variant === 'stmt1') {
      // Warm deep A3 -> gentle open fifth/ninth string swell (NOT a shrill lonely E4!)
      tail.push(
        [57, 8.5, 4.0, vMain * 0.92],  // A3 warm cello/horn resolution
        [62, 12.5, 1.8, vMain * 0.82], // D4 gentle breath
        [57, 14.3, 1.7, vMain * 0.78]  // A3
      );
      // Warm inner harmony pad on D3 + E3 + A3
      strings.push([50, b + 8.5, 7.2, 0.56], [52, b + 9.0, 5.5, 0.42]);
    } else if (variant === 'stmt2') {
      // Noble A3 -> radiant warm D-major F#3/F#4 orchestral lift
      tail.push(
        [57, 8.5, 4.0, vMain * 0.94],
        [54, 12.5, 3.3, vMain * 0.9]
      );
      strings.push([62, b + 8.5, 4.0, 0.62], [66, b + 12.5, 3.2, 0.64]);
    } else if (variant === 'stmt3') {
      // High strings descend D4 -> A3 -> Bb3 -> G3 (deeply emotional Gm turnaround)
      tail.push(
        [62, 8.5, 2.0, vMain * 0.95],
        [57, 10.5, 2.0, vMain * 0.94],
        [58, 12.5, 2.0, vMain * 0.95],
        [55, 14.5, 1.5, vMain * 0.92]
      );
    } else if (variant === 'finale1') {
      // Drop 3 soaring climb matching original 157s–163s: radiant A4/F#4 -> soaring Phrygian Eb5 -> D5 -> Bb4
      tail.push(
        [69, 8.5, 3.8, vMain * 0.96],
        [75, 12.5, 2.0, vMain * 0.98],
        [74, 14.5, 0.75, vMain * 0.94],
        [70, 15.25, 0.8, vMain * 0.96]
      );
      strings.push([66, b + 8.5, 3.8, 0.68], [63, b + 12.5, 2.0, 0.66]);
    } else {
      // Climax 1 & 2 (Bars 42–49): Monumental soaring A4 + E5 brass & string hold
      tail.push(
        [69, 8.5, 4.0, vMain],
        [69, 12.5, 1.5, vMain * 0.96],
        [76, 14.0, 1.95, vMain * 0.98]
      );
    }

    const fullLine = [...motif, ...tail];
    for (const [m, off, d, v] of fullLine) {
      // Statement 1 & 2: warm deep cello+viola strings + silky French horn/brass (NO harsh buzz!)
      const stringPitch = variant === 'stmt1' ? m - 12 : m;
      strings.push([stringPitch, b + off, d, v * 0.94]);
      if (variant === 'stmt2') {
        strings.push([m - 12, b + off, d, v * 0.84]);
      }
      if (hasHighViolins) {
        strings.push([m + 12, b + off, d, v * (isClimax ? 0.92 : 0.78)]);
        strings.push([m - 12, b + off, d, v * 0.82]);
      }
      // Warm French horn / brass doubling
      brass.push([variant === 'stmt1' ? m - 12 : m, b + off, d, v * (isClimax ? 0.86 : 0.78)]);
      if (isClimax) {
        electricCello.push([m - 12, b + off, d, v * 0.72]);
      }
      if (variant === 'finale1') {
        // Keep mizmar in its warm resonant register (unison m, not screeching m+12!)
        mizmar.push([m, b + off, d, v * 0.5]);
      }
    }

    // Lush deep contrabass / bass harmonic progression
    const bassProg: [number, number, number][] =
      variant === 'stmt3'
        ? [
            [38, 0, 3.5], [43, 3.5, 1.0],
            [42, 4.5, 1.0], [38, 5.5, 1.0], [39, 6.5, 1.0], [34, 7.5, 1.0],
            [38, 8.5, 3.8], [34, 12.3, 2.2], [43, 14.5, 1.5],
          ]
        : [
            [38, 0, 1.5], [41, 1.5, 1.0], [45, 2.5, 1.0], [43, 3.5, 1.0],
            [42, 4.5, 1.0], [38, 5.5, 1.0], [36, 6.5, 1.0], [34, 7.5, 1.0],
            [38, 8.5, 4.0], [variant === 'stmt1' ? 36 : 45, 12.5, 2.0], [variant === 'stmt1' ? 43 : 42, 14.5, 1.5],
          ];

    for (const [bm, off, d] of bassProg) {
      // Smooth orchestral low-string foundation in Statements 1 & 2
      strings.push([bm, b + off, d + 0.1, variant === 'stmt1' ? 0.82 : 0.88]);
      if (isClimax) {
        const steps = Math.max(1, Math.round(d * 2));
        for (let s = 0; s < steps; s++) {
          hybridBass.push([bm, b + off + s * 0.5, 0.44, s === 0 ? 0.92 : 0.76]);
        }
      } else if (variant === 'stmt3') {
        // Statement 3 introduces gentle pulsing low bass undercurrent
        const steps = Math.max(1, Math.round(d * 2));
        for (let s = 0; s < steps; s++) {
          hybridBass.push([bm, b + off + s * 0.5, 0.44, s === 0 ? 0.68 : 0.54]);
        }
      }
    }

    // Braam ONLY on downbeat anchors in climax (not cluttering lyrical statements!)
    if (isClimax) {
      braam.push([38, b, 2.5, 0.92], [34, b + 7.5, 1.2, 0.86], [38, b + 8.5, 2.5, 0.9]);
    } else if (variant === 'stmt1' || variant === 'stmt2') {
      braam.push([38, b, 2.2, 0.58]);
    }

    // Warm dark choir enters softly on Statement 3, full grandeur in Climax
    if (variant === 'stmt3' || isClimax) {
      const cVel = isClimax ? 0.84 : 0.44;
      addChord(choir, [50, 57, 62, 65], b, 3.5, cVel);
      addChord(choir, [55, 58, 62, 67], b + 3.5, 1.0, cVel);
      addChord(choir, [50, 54, 57, 62], b + 4.5, 2.0, cVel);
      addChord(choir, variant === 'stmt3' ? [51, 55, 58, 63] : [48, 55, 60, 64], b + 6.5, 1.0, cVel);
      addChord(choir, [46, 53, 58, 62], b + 7.5, 1.0, cVel);
      addChord(choir, [45, 52, 57, 64], b + 8.5, 7.2, cVel);
    }

    // Staccato strings ONLY in Climax (zero distracting metronome buzz in lyrical Statements 1-3!)
    if (isClimax) {
      for (let s = 0; s < 32; s++) {
        const off = s * 0.5;
        const root = off < 3.5 ? 50 : off < 6.5 ? 50 : off < 8.5 ? 46 : off < 12.5 ? 50 : 45;
        staccato.push([root + (s % 2 === 0 ? 0 : 7), b + off, 0.32, s % 2 === 0 ? 0.72 : 0.56]);
      }
    }

    // Cinematic War Drums tailored per section intensity
    for (let barIdx = 0; barIdx < 4; barIdx++) {
      const bb = b + barIdx * 4;
      if (isClimax) {
        drums.push(
          [36, bb, 0.8, 1.0],
          [38, bb + 0.75, 0.35, 0.8],
          [36, bb + 1.5, 0.7, 0.94],
          [38, bb + 2.0, 0.4, 0.88],
          [51, bb + 2.0, 0.5, 0.66],
          [36, bb + 2.75, 0.6, 0.92],
          [45, bb + 3.25, 0.4, 0.82],
          [38, bb + 3.5, 0.35, 0.88],
          [48, bb + 3.75, 0.3, 0.76]
        );
        if (barIdx === 0) drums.push([49, bb, 2.5, 0.88], [46, bb, 1.0, 0.62]);
      } else {
        // Stately, deep, unhurried orchestral war drums (never frantic!)
        drums.push(
          [36, bb, 0.95, 0.92],
          [45, bb + 1.5, 0.55, 0.72],
          [36, bb + 2.25, 0.85, 0.86],
          [45, bb + 3.5, 0.5, 0.74]
        );
        if (barIdx === 0) drums.push([49, bb, 2.4, 0.72]);
      }
    }
  };

  // ===========================================================================
  // SECTION 4: BARS 18–29 (Beats 68..116 | 0:52.3–1:29.2) — SYMPHONIC THEME x3
  // ===========================================================================
  emitThemeCycle(68, 'stmt1'); // 52.3s–64.6s: Pure warm cello/low strings + French horns
  emitThemeCycle(84, 'stmt2'); // 64.6s–76.9s: Full mid-range orchestral richness -> radiant F#
  emitThemeCycle(100, 'stmt3'); // 76.9s–89.2s: High violins soar + Eb Phrygian twist + pulsing bass

  // ===========================================================================
  // SECTION 5: BARS 30–33 (Beats 116..132 | 1:29.2–1:41.5) — DARK TENSION RISER
  // Tightening D low-string chug + crescendo brass/strings climbing into Drop 1
  // ===========================================================================
  for (let i = 0; i < 32; i++) {
    const beat = 116 + i * 0.5;
    const progress = i / 31;
    const baseMidi = i < 24 ? 38 : i < 28 ? 40 : 34; // D -> E -> Bb push
    hybridBass.push([baseMidi, beat, 0.42, 0.6 + progress * 0.38]);
    electricCello.push([baseMidi + 12, beat, 0.4, 0.52 + progress * 0.42]);
    staccato.push([baseMidi + 12, beat, 0.34, 0.48 + progress * 0.42]);
    if (i >= 8) {
      drums.push([i % 2 === 0 ? 36 : 45, beat, 0.45, 0.52 + progress * 0.46]);
    }
  }
  // Dramatic rising sustained tension chords
  addChord(strings, [50, 57, 62], 116, 8.0, 0.7);
  addChord(strings, [50, 57, 62, 69], 124, 4.0, 0.84);
  addChord(strings, [52, 59, 64, 71], 128, 2.0, 0.9);
  addChord(strings, [58, 62, 65, 70], 130, 1.95, 0.96);
  brass.push([50, 116, 8.0, 0.64], [57, 124, 4.0, 0.8], [64, 128, 2.0, 0.9], [65, 130, 1.95, 0.96]);
  braam.push([38, 124, 3.8, 0.78], [34, 130, 1.95, 0.96]);
  drums.push(
    [36, 130, 0.6, 0.96],
    [38, 130.5, 0.4, 0.9],
    [36, 131, 0.5, 1.0],
    [38, 131.5, 0.4, 0.96],
    [46, 131.75, 0.6, 0.82]
  );

  // ===========================================================================
  // SECTION 6: BARS 34–41 (Beats 132..164 | 1:41.5–2:06.2) — DROP 1 INDUSTRIAL RIFF
  // Clean, brutal, spacious Modern Warfare syncopated riff: D -> Eb -> D -> F -> G (x4)
  // Zero melodic/choir clutter — pure heavy drums, distorted cello, hybrid bass & Braam!
  // ===========================================================================
  for (let rep = 0; rep < 4; rep++) {
    const rb = 132 + rep * 8;
    const isLast = rep === 3;

    // Exact acoustic-mapped riff rhythm: 0.0 D2 -> 1.5 Eb2 -> 2.5 D2 -> 4.0 D2 -> 5.8 F2 -> 7.2 G2
    const riffHits: [number, number, number, number][] = isLast
      ? [
          [38, 0.0, 1.2, 1.0],
          [39, 1.5, 0.85, 0.94],
          [38, 2.5, 1.2, 0.96],
          [38, 4.0, 0.95, 0.96],
          [39, 5.0, 0.95, 0.96],
          [45, 6.0, 1.95, 1.0], // Monumental A surge into Drop 2!
        ]
      : [
          [38, 0.0, 1.2, 1.0],
          [39, 1.5, 0.85, 0.94],
          [38, 2.5, 1.2, 0.96],
          [38, 4.0, 1.5, 0.92],
          [41, 5.85, 1.2, 1.0], // Iconic F2 slam!
          [43, 7.2, 0.75, 0.98], // Iconic G2 punch!
        ];

    // Ferocious Modern Warfare Drop 1: relentless 16th-note industrial drum/bass assault + D-Eb-D-F-G slams
    for (const [m, off, d, v] of riffHits) {
      braam.push([m, rb + off, d, v * 0.84]);
      electricCello.push([m, rb + off, d, v], [m + 7, rb + off, d, v * 0.76], [m + 12, rb + off, d, v * 0.86]);
      brass.push([m + 12, rb + off, d, v * 0.78]);
    }
    // High-energy driving 8th/16th industrial chug underneath the Drop 1 slams
    for (let s = 0; s < 32; s++) {
      const off = s * 0.25;
      const curRoot =
        off < 1.5 ? 38 : off < 2.5 ? 39 : off < 5.85 ? 38 : isLast ? (off < 6.0 ? 39 : 45) : off < 7.2 ? 41 : 43;
      if (s % 2 === 0) {
        hybridBass.push([curRoot, rb + off, 0.36, s % 4 === 0 ? 0.96 : 0.78]);
      }
      staccato.push([
        curRoot + 12 + (s % 4 === 0 ? 0 : s % 4 === 2 ? 7 : 12),
        rb + off,
        0.18,
        s % 4 === 0 ? 0.82 : 0.64,
      ]);
    }
    if (isLast) {
      addChord(strings, [45, 52, 57, 64, 69], rb + 6.0, 1.95, 0.94);
      addChord(choir, [45, 52, 57, 64, 69], rb + 6.0, 1.95, 0.86);
    }

    // Relentless Modern Warfare industrial war-drum assault (16th-note drive + massive backbeat snare & anvils!)
    for (let bIdx = 0; bIdx < 2; bIdx++) {
      const db = rb + bIdx * 4;
      drums.push(
        [36, db + 0.0, 0.75, 1.0],
        [45, db + 0.25, 0.25, 0.76],
        [36, db + 0.5, 0.6, 0.92],
        [48, db + 0.75, 0.25, 0.78],
        [38, db + 1.0, 0.4, 0.96], // Explosive heavy military snare backbeat
        [51, db + 1.0, 0.45, 0.76],
        [45, db + 1.25, 0.25, 0.76],
        [36, db + 1.5, 0.65, 0.95],
        [48, db + 1.75, 0.25, 0.8],
        [36, db + 2.0, 0.75, 0.98],
        [45, db + 2.25, 0.25, 0.78],
        [36, db + 2.5, 0.6, 0.92],
        [48, db + 2.75, 0.25, 0.8],
        [38, db + 3.0, 0.42, 0.98], // Second heavy backbeat slam
        [51, db + 3.0, 0.45, 0.82],
        [45, db + 3.25, 0.25, 0.82],
        [36, db + 3.5, 0.5, 0.94],
        [48, db + 3.75, 0.25, 0.86]
      );
      if (bIdx === 0) drums.push([49, db, 2.2, 0.86], [46, db, 0.95, 0.74]);
      if (bIdx === 1) drums.push([46, db + 1.85, 0.95, 0.78]);
    }
  }

  // ===========================================================================
  // SECTION 7: BARS 42–49 (Beats 164..196 | 2:06.2–2:30.8) — DROP 2 FULL CLIMAX
  // ===========================================================================
  emitThemeCycle(164, 'climax1');
  emitThemeCycle(180, 'climax2');

  // ===========================================================================
  // SECTION 8: BARS 50–57 (Beats 196..228 | 2:30.8–2:55.4) — DROP 3 FINALE
  // ===========================================================================
  emitThemeCycle(196, 'finale1');

  // Bars 54–57: Ultimate Harmonic Surge (matched to 163.1s–175.4s: Dm -> Bb -> Dm -> C -> D/A -> Bb -> Cm -> A7 E5!)
  const finaleLead: [number, number, number, number][] = [
    [65, 212.2, 2.25, 0.9],   // F4 -> soaring F5
    [70, 214.45, 1.55, 0.92], // Bb4 lift
    [66, 216.0, 0.95, 0.88],  // F#4 dramatic tension
    [65, 217.0, 1.45, 0.9],   // F4
    [72, 218.5, 0.95, 0.92],  // C5
    [70, 219.5, 0.6, 0.9],    // Bb4
    [69, 220.2, 1.25, 0.94],  // A4
    [74, 221.45, 1.0, 0.94],  // D5 heroic swell
    [70, 222.45, 1.0, 0.95],  // Bb4
    [74, 223.45, 1.0, 0.96],  // D5
    [75, 224.45, 1.0, 0.96],  // Eb5 Phrygian surge
    [77, 225.45, 1.0, 0.96],  // F5
    [76, 226.45, 1.55, 0.98], // E5 monumental A7 dominant peak (exact 174.15s original climax!)
  ];
  for (const [m, beat, d, v] of finaleLead) {
    strings.push([m, beat, d + 0.08, v * 0.84], [m + 12, beat, d + 0.08, v * 0.86]);
    brass.push([m, beat, d, v * 0.86]);
    electricCello.push([m - 12, beat, d, v * 0.74]);
    mizmar.push([m, beat, d, v * 0.44]);
    if (beat >= 220) {
      kamancheh.push([m, beat, d, 0.56]);
    }
  }

  addChord(choir, [50, 57, 62, 65], 212, 2.45, 0.78);
  addChord(choir, [46, 53, 58, 62, 70], 214.5, 1.5, 0.82);
  addChord(choir, [50, 57, 62, 65], 216, 2.45, 0.78);
  addChord(choir, [48, 55, 60, 67], 218.5, 1.5, 0.82);
  addChord(choir, [45, 52, 57, 64, 69], 220, 2.45, 0.84);
  addChord(choir, [46, 53, 58, 65, 70], 222.5, 2.0, 0.86);
  addChord(choir, [48, 55, 60, 67, 72], 224.5, 2.0, 0.88);
  addChord(choir, [45, 52, 57, 61, 67, 76], 226.5, 1.5, 0.9);

  braam.push(
    [38, 212, 2.3, 0.82],
    [34, 214.5, 1.4, 0.82],
    [38, 216, 2.3, 0.82],
    [36, 218.5, 1.4, 0.82],
    [45, 220, 2.3, 0.84],
    [34, 222.5, 1.9, 0.86],
    [36, 224.5, 1.9, 0.86],
    [45, 226.5, 1.45, 0.88]
  );

  for (let i = 0; i < 32; i++) {
    const beat = 212 + i * 0.5;
    const root =
      beat < 214.5 ? 38 : beat < 216 ? 34 : beat < 218.5 ? 38 : beat < 220 ? 36 : beat < 222.5 ? 45 : beat < 224.5 ? 34 : beat < 226.5 ? 36 : 45;
    hybridBass.push([root, beat, 0.44, 0.84]);
    staccato.push([root + 12, beat, 0.3, 0.66]);
    if (beat >= 224) {
      drums.push([i % 2 === 0 ? 36 : 38, beat, 0.4, 0.92]);
      if (i % 2 === 0) drums.push([51, beat, 0.45, 0.7]);
    }
  }
  for (let barIdx = 0; barIdx < 3; barIdx++) {
    const db = 212 + barIdx * 4;
    drums.push(
      [36, db, 0.8, 0.96],
      [49, db, 2.4, 0.86],
      [46, db, 1.0, 0.64],
      [38, db + 0.75, 0.4, 0.82],
      [36, db + 1.5, 0.7, 0.92],
      [38, db + 2.0, 0.4, 0.88],
      [51, db + 2.0, 0.5, 0.72],
      [36, db + 2.75, 0.65, 0.92],
      [45, db + 3.25, 0.4, 0.82],
      [38, db + 3.5, 0.4, 0.88]
    );
  }

  // ===========================================================================
  // SECTION 9: BARS 58–60 (Beats 228..240 | 2:55.4–3:04.6) — NUCLEAR IMPACT & DESOLATE TAIL
  // Crisp monumental downbeat stinger (1.0 beat cutoff) -> immediate cavernous sub/wind decay!
  // ===========================================================================
  addChord(strings, [38, 50, 57, 62, 65], 228, 1.05, 0.92);
  addChord(brass, [50, 57, 62, 65], 228, 0.95, 0.94);
  addChord(choir, [50, 57, 62, 65], 228, 1.05, 0.86);
  electricCello.push([38, 228, 0.95, 0.9]);
  braam.push([38, 228, 2.2, 0.96]);
  hybridBass.push([38, 228, 1.1, 0.9]);
  darkAmbience.push([38, 228.4, 9.6, 0.46]); // Cold desolate post-impact wind fadeout
  drums.push(
    [36, 228, 1.2, 1.0],
    [38, 228, 0.55, 0.96],
    [49, 228, 3.6, 1.0],
    [46, 228, 1.5, 0.82]
  );

  return {
    id: 'preset-epic-chinese-war',
    title: 'Call of Duty: Modern Warfare 4 · 主题曲复刻',
    subtitle: 'D 小调 78 BPM 全编 11 轨电影原声复刻（深沉巨鼓 / 战地哀嚎 / 中东双簧管 / 交响弦乐 / 圆号铜管 / 失真电大提琴 / 暗黑合唱）',
    bpm: 78,
    timeSignature: { numerator: 4, denominator: 4 },
    keySignature: { tonic: 2, mode: 'minor' },
    mastering: {
      // Matched to original MW4 cinematic weight with crisp string/brass presence
      eqBands: [
        { hz: 63, gainDb: 3.4, q: 0.85 },
        { hz: 125, gainDb: 2.0, q: 0.95 },
        { hz: 420, gainDb: 0.8, q: 1.0 },
        { hz: 1400, gainDb: -0.6, q: 1.0 },
        { hz: 3500, gainDb: -1.4, q: 0.9 },
        { hz: 8000, gainDb: -3.2, q: 0.8 },
      ],
      lowCutHz: 26,
      width: 1.22,
      loudnessCurveDb: [
        -3.5, -6, -7.5, -4.5, -3.5, -4.5, -5.5, -4.5,
        -5.5, -5.5, -7.5, -8.5, -7.5, -6.5, -7.5, -8.5, -9.5,
        -2.5, -2.5, -2.0, -3.0, -2.5, -2.0, -2.0, -3.0,
        -2.0, -2.0, -3.0, -3.0, -2.0, -1.0, 0.0, 0.5,
        1.2, 0.9, 1.2, 0.9, 1.2, 0.9, 1.2, 1.4,
        1.2, 1.2, 1.2, 1.4, 1.4, 1.4, 1.4, 1.5,
        1.4, 1.4, 1.4, 1.5, 1.5, 1.6, 1.7, 1.8,
        1.4, -6, -13, -20,
      ],
      loudnessHopSec: 3.077,
      loudnessDepth: 0.65,
      outputGainDb: 0.8,
      limiterCeilingDb: -0.6,
      source: 'measured',
    },
    tracks: [
      {
        id: 'mw_kamancheh',
        name: '战地哀嚎独奏 · 卡曼查',
        instrument: 'kamancheh',
        color: '#d97706',
        volume: 0.88,
        pan: -0.06,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwk', kamancheh),
      },
      {
        id: 'mw_mizmar',
        name: '荒漠双簧管 · 杜杜克长鸣',
        instrument: 'mizmar',
        color: '#ea580c',
        volume: 0.82,
        pan: 0.06,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwm', mizmar),
      },
      {
        id: 'mw_strings',
        name: '交响弦乐群 · 史诗齐奏',
        instrument: 'string_ensemble',
        color: '#16a34a',
        volume: 0.94,
        pan: 0.08,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwst', strings),
      },
      {
        id: 'mw_brass',
        name: '电影圆号与暗黑铜管群',
        instrument: 'brass_section',
        color: '#b45309',
        volume: 0.86,
        pan: -0.1,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwb', brass),
      },
      {
        id: 'mw_ecello',
        name: '过载电大提琴 · 重型 Riff',
        instrument: 'electric_cello',
        color: '#0f766e',
        volume: 0.86,
        pan: -0.08,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwec', electricCello),
      },
      {
        id: 'mw_staccato',
        name: '顿弓断奏弦乐 · 冲锋驱动',
        instrument: 'staccato_strings',
        color: '#0d9488',
        volume: 0.66,
        pan: 0.16,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwsp', staccato),
      },
      {
        id: 'mw_ambience',
        name: '暗黑废墟风洞铺底',
        instrument: 'dark_pad',
        color: '#0284c7',
        volume: 0.62,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwa', darkAmbience),
      },
      {
        id: 'mw_choir',
        name: '暗黑史诗大合唱',
        instrument: 'epic_choir',
        color: '#9333ea',
        volume: 0.78,
        pan: 0.06,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwc', choir),
      },
      {
        id: 'mw_braam',
        name: '电影铜管重击 Braam',
        instrument: 'cinematic_braam',
        color: '#7f1d1d',
        volume: 0.72,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwbr', braam),
      },
      {
        id: 'mw_bass',
        name: '史诗工业重低音墙',
        instrument: 'hybrid_epic_bass',
        color: '#18181b',
        volume: 0.72,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwhb', hybridBass),
      },
      {
        id: 'mw_drums',
        name: '现代战争深沉工业战鼓',
        instrument: 'drum_industrial_war',
        color: '#dc2626',
        volume: 0.98,
        pan: 0,
        muted: false,
        solo: false,
        transpose: 0,
        notes: mkNotes('mwd', drums),
      },
    ],
  };
}

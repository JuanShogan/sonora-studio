export interface PluckParams {
  freq: number;
  durationSec: number;
  sampleRate: number;
  brightness: number; // 0.1..0.98 (controls lowpass damping inside delay loop)
  decay: number; // 0.985..0.9992
  pickPosition: number; // 0.05..0.5 (comb filter notch position along string)
  attackCrispness: number; // 0..1
  pitchGlideCents?: number; // subtle initial pitch bend (e.g. Guzheng/Pipa expressiveness)
}

/**
 * Generates a physically modeled plucked string AudioBuffer via extended Karplus-Strong synthesis.
 */
export function renderKarplusStrongBuffer(
  ctx: BaseAudioContext,
  params: PluckParams
): AudioBuffer {
  const { freq, durationSec, sampleRate, brightness, decay, pickPosition, attackCrispness } = params;
  const clampedFreq = Math.max(40, Math.min(3500, freq));
  const length = Math.max(256, Math.floor(Math.min(4.2, durationSec) * sampleRate));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const out = buffer.getChannelData(0);

  const periodFloat = sampleRate / clampedFreq;
  const period = Math.max(4, Math.round(periodFloat));
  const delayLine = new Float32Array(period);

  // Deterministic PRNG seeded by frequency so repeated notes feel consistent yet natural
  let seed = (Math.floor(clampedFreq * 100) * 2654435761) >>> 0;
  const nextRand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  // Fill excitation delay line with shaped noise burst
  let prev = 0;
  const smooth = 1 - Math.max(0.05, Math.min(0.95, attackCrispness));
  for (let i = 0; i < period; i++) {
    const raw = nextRand();
    prev = prev * smooth + raw * (1 - smooth);
    delayLine[i] = prev;
  }

  // Apply pick-position comb filter (simulates plucking point along the string)
  const pickDelay = Math.max(1, Math.min(period - 1, Math.round(period * pickPosition)));
  const shaped = new Float32Array(period);
  let mean = 0;
  for (let i = 0; i < period; i++) {
    const idx2 = (i - pickDelay + period) % period;
    shaped[i] = delayLine[i] - delayLine[idx2] * 0.65;
    mean += shaped[i];
  }
  mean /= period;
  let peak = 0.001;
  for (let i = 0; i < period; i++) {
    shaped[i] -= mean;
    const a = Math.abs(shaped[i]);
    if (a > peak) peak = a;
  }
  for (let i = 0; i < period; i++) {
    delayLine[i] = shaped[i] / peak;
  }

  // Frequency-compensated decay so higher notes don't vanish too fast
  const freqComp = Math.pow(decay, Math.max(0.45, Math.min(1.6, 220 / clampedFreq)));
  const blend = Math.max(0.15, Math.min(0.92, brightness));
  const oneMinusBlend = 1 - blend;

  let readIdx = 0;
  let prevOut = 0;
  for (let i = 0; i < length; i++) {
    const curr = delayLine[readIdx];
    const nextIdx = (readIdx + 1) % period;
    const next = delayLine[nextIdx];

    // Weighted two-point averaging filter inside the string feedback loop
    const filtered = (curr * blend + next * oneMinusBlend) * freqComp;
    delayLine[readIdx] = filtered;
    // Slight one-pole smoothing for natural warmth
    prevOut = curr * 0.85 + prevOut * 0.15;
    out[i] = prevOut;
    readIdx = nextIdx;
  }

  // Smooth fade-out tail (last 25ms) to avoid clicks
  const fadeSamples = Math.min(length, Math.floor(sampleRate * 0.025));
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    out[length - 1 - i] *= t;
  }

  return buffer;
}

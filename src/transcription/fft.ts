/**
 * Fast iterative Radix-2 Cooley-Tukey FFT and signal processing helpers.
 */

const bitRevCache = new Map<number, Uint32Array>();
const cosCache = new Map<number, Float32Array>();
const sinCache = new Map<number, Float32Array>();
const hannCache = new Map<number, Float32Array>();

function ensureFftTables(n: number) {
  if (bitRevCache.has(n)) return;
  const bits = Math.round(Math.log2(n));
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = r;
  }
  const half = n >> 1;
  const cos = new Float32Array(half);
  const sin = new Float32Array(half);
  for (let k = 0; k < half; k++) {
    const angle = (-2 * Math.PI * k) / n;
    cos[k] = Math.cos(angle);
    sin[k] = Math.sin(angle);
  }
  bitRevCache.set(n, rev);
  cosCache.set(n, cos);
  sinCache.set(n, sin);
}

export function getHannWindow(n: number): Float32Array {
  const cached = hannCache.get(n);
  if (cached) return cached;
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
  }
  hannCache.set(n, win);
  return win;
}

/**
 * In-place Radix-2 FFT. Length of re and im must be a power of 2.
 */
export function fftRadix2(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  ensureFftTables(n);
  const rev = bitRevCache.get(n)!;
  const cos = cosCache.get(n)!;
  const sin = sinCache.get(n)!;

  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < halfSize; k++) {
        const idx = k * step;
        const wr = cos[idx];
        const wi = sin[idx];
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfSize;
        const or = re[oddIdx];
        const oi = im[oddIdx];
        const tr = wr * or - wi * oi;
        const ti = wr * oi + wi * or;
        re[oddIdx] = re[evenIdx] - tr;
        im[oddIdx] = im[evenIdx] - ti;
        re[evenIdx] += tr;
        im[evenIdx] += ti;
      }
    }
  }
}

/**
 * Mix multi-channel audio down to mono and resample cleanly to targetSampleRate.
 */
export function downmixAndResample(
  channels: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate: number,
  maxDurationSec = 150
): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const srcLen = Math.min(channels[0].length, Math.floor(sourceSampleRate * maxDurationSec));
  const mono = new Float32Array(srcLen);
  const invCh = 1 / channels.length;
  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < srcLen; i++) {
      mono[i] += data[i] * invCh;
    }
  }

  // Normalize peak safely so quiet recordings transcribe reliably
  let peak = 0;
  for (let i = 0; i < srcLen; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-5) {
    const scale = 0.92 / peak;
    for (let i = 0; i < srcLen; i++) {
      mono[i] *= scale;
    }
  }

  if (Math.abs(sourceSampleRate - targetSampleRate) < 1) {
    return mono;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const out = new Float32Array(outLen);

  if (ratio > 1) {
    // Box-averaged decimation acts as lightweight lowpass anti-aliasing filter
    for (let i = 0; i < outLen; i++) {
      const start = i * ratio;
      const end = Math.min(srcLen, (i + 1) * ratio);
      const s0 = Math.floor(start);
      const s1 = Math.max(s0 + 1, Math.ceil(end));
      let sum = 0;
      for (let j = s0; j < s1; j++) {
        sum += mono[j];
      }
      out[i] = sum / (s1 - s0);
    }
  } else {
    // Linear upsampling
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = mono[idx] ?? 0;
      const b = mono[Math.min(srcLen - 1, idx + 1)] ?? a;
      out[i] = a + (b - a) * frac;
    }
  }

  return out;
}

export function computeWaveformPeaks(samples: Float32Array, buckets = 160): number[] {
  if (samples.length === 0) return Array(buckets).fill(0);
  const blockSize = Math.max(1, Math.floor(samples.length / buckets));
  const peaks: number[] = [];
  for (let i = 0; i < buckets; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > maxVal) maxVal = a;
    }
    peaks.push(Math.round(maxVal * 1000) / 1000);
  }
  return peaks;
}

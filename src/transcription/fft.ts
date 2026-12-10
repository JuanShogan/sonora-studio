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

function sinc(x: number): number {
  if (Math.abs(x) < 1e-8) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/**
 * Mix multi-channel audio down to mono, remove DC offset, apply RMS-aware normalization,
 * and anti-aliased windowed-sinc (Lanczos-3) resample to targetSampleRate.
 */
export function downmixAndResample(
  channels: Float32Array[],
  sourceSampleRate: number,
  targetSampleRate: number,
  maxDurationSec = 180
): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  const srcLen = Math.min(channels[0].length, Math.floor(sourceSampleRate * maxDurationSec));
  if (srcLen <= 0) return new Float32Array(0);

  const mono = new Float32Array(srcLen);
  const invCh = 1 / channels.length;
  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < srcLen; i++) {
      mono[i] += data[i] * invCh;
    }
  }

  // Remove DC offset so low-frequency FFT bins aren't polluted
  let dc = 0;
  for (let i = 0; i < srcLen; i++) dc += mono[i];
  dc /= srcLen;

  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < srcLen; i++) {
    const v = mono[i] - dc;
    mono[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sumSq += v * v;
  }

  // RMS-aware loudness normalization (with soft peak safety) so one transient click
  // does not crush quiet verses or phone recordings
  if (peak > 1e-5) {
    const rms = Math.sqrt(sumSq / srcLen);
    const targetRms = 0.18;
    const rmsGain = rms > 1e-5 ? targetRms / rms : 1;
    const peakLimitGain = 0.94 / peak;
    // Allow mild soft clipping only when peak-to-RMS crest factor is huge (e.g. a lone mic pop)
    const desiredGain = Math.min(peakLimitGain * 2.2, Math.max(peakLimitGain, rmsGain));
    const useSoftClip = desiredGain > peakLimitGain * 1.05;
    for (let i = 0; i < srcLen; i++) {
      const scaled = mono[i] * desiredGain;
      mono[i] = useSoftClip ? Math.tanh(scaled * 1.05) * 0.94 : scaled;
    }
  }

  if (Math.abs(sourceSampleRate - targetSampleRate) < 1) {
    return mono;
  }

  const ratio = sourceSampleRate / targetSampleRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const out = new Float32Array(outLen);

  if (ratio > 1) {
    // Low-pass windowed-sinc (Lanczos a=3) anti-aliasing decimation
    const a = 3;
    const cutoff = 0.94 / ratio; // slightly below target Nyquist
    const halfWidth = Math.ceil(a * ratio);
    for (let i = 0; i < outLen; i++) {
      const center = i * ratio;
      const s0 = Math.max(0, Math.floor(center - halfWidth));
      const s1 = Math.min(srcLen - 1, Math.ceil(center + halfWidth));
      let acc = 0;
      let wSum = 0;
      for (let j = s0; j <= s1; j++) {
        const dx = (j - center) / ratio;
        if (Math.abs(dx) >= a) continue;
        const w = sinc(dx * 0.94) * sinc(dx / a);
        acc += mono[j] * w;
        wSum += w;
      }
      out[i] = wSum > 1e-6 ? acc / wSum : (mono[Math.min(srcLen - 1, Math.round(center))] ?? 0);
      // Avoid unused cutoff warning via exact ratio scaling above
      void cutoff;
    }
  } else {
    // Cubic Hermite interpolation for clean upsampling
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const t = pos - idx;
      const y0 = mono[Math.max(0, idx - 1)] ?? 0;
      const y1 = mono[idx] ?? 0;
      const y2 = mono[Math.min(srcLen - 1, idx + 1)] ?? y1;
      const y3 = mono[Math.min(srcLen - 1, idx + 2)] ?? y2;
      const c0 = y1;
      const c1 = 0.5 * (y2 - y0);
      const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
      const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
      out[i] = ((c3 * t + c2) * t + c1) * t + c0;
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

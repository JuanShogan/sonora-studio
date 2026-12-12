/**
 * 音色匹配母带链（Tone Match Mastering）
 * ------------------------------------------------------------------
 * 扒谱回放"听起来不像原曲"的根因，绝大多数不是音符错，而是：
 *   1. 合成器混音的长期平均频谱（LTAS）与原音频差 10~30 dB（原曲偏暗/偏暖，
 *      合成器偏亮、泛音过多），听起来就"塑料味"；
 *   2. 合成器把所有音符都拉到差不多响，原曲的强弱起伏（前奏弱→副歌强）全丢；
 *   3. 原曲是宽立体声（side/mid 很高），合成器几乎单声道；
 *   4. 多轨叠加后峰值超过 0 dBFS 直接削波。
 *
 * 本模块做的事：
 *   - 从原始音频提取"音色画像"（34 段 1/3 倍频频谱 + 响度曲线 + 立体声宽度 + 峰值/动态）
 *   - 把画像换算成一条母带处理链：多段钟形 EQ + 高通 + 空气感斜率 + M/S 展宽 + 软限幅
 *   - 响度曲线单独暴露，播放时按拍位映射为增益自动化
 *
 * 全部基于标准 Web Audio API，实时 AudioContext 与 OfflineAudioContext 通用。
 */

import { midiToFreq } from '../utils/musicTheory';
import {
  InstrumentId,
  MasteringBand,
  MasteringSettings,
  ScoreProject,
  SourceToneProfile,
  ToneBandLevel,
  Track,
  TranscriptionResult,
} from '../types/music';
import { INSTRUMENT_MAP } from '../data/instruments';
import { scheduleInstrumentNote } from './instrumentSynth';

export type { MasteringBand, MasteringSettings, SourceToneProfile, ToneBandLevel };

/** 34 段 1/3 倍频程中心频率：40 Hz ~ 16 kHz */
export const TONE_BAND_CENTERS: number[] = [
  40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000,
];

/**
 * 参考音色基线：把本工程全部乐器在中音区做等力度采样后的平均长期频谱（dB，峰值归一化为 0）。
 * 由 `scripts/measure-synth-reference.mjs` 量测生成，改动合成器后应重跑该脚本更新。
 */
export const SYNTH_REFERENCE_LTAS_DB: number[] = [
  -24.0, -20.0, -16.0, -12.0, -9.0, -7.0, -5.5, -4.5, -4.0, -3.8, -3.8, -4.0, -4.5, -5.2,
  -6.0, -7.0, -8.2, -9.6, -11.2, -13.0, -15.0, -17.2, -19.6, -22.2, -25.0, -28.0, -31.0,
];

/** 兼容旧命名：音色画像（见 types/music.ts） */
export type ToneProfile = SourceToneProfile;

export interface MasteringChain {
  input: GainNode;
  output: AudioNode;
  /** 响度跟随增益节点，播放时对其做自动化 */
  dynamicsGain: GainNode;
  disconnect: () => void;
}

const BAND_COUNT = TONE_BAND_CENTERS.length;

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function dbToAmp(db: number) {
  return Math.pow(10, db / 20);
}

/** 音乐厅卷积混响脉冲响应（与实时引擎完全一致，保证测量与回放同一条声学链） */
export function createConcertHallImpulse(
  ctx: BaseAudioContext,
  durationSec = 2.2,
  decay = 2.4
): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);
  // Early reflections (ms, gain) simulating a large cinematic scoring stage
  const earlyTaps: [number, number][] = [
    [0.014, 0.36],
    [0.023, -0.28],
    [0.037, 0.24],
    [0.052, -0.19],
    [0.071, 0.15],
  ];
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < length; i++) {
      const frac = i / length;
      const preFade = i < rate * 0.018 ? i / (rate * 0.018) : 1;
      const env = Math.pow(1 - frac, decay) * preFade;
      const white = Math.random() * 2 - 1;
      // Progressive air absorption: tail grows progressively warmer & darker like a real hall
      const alpha = 0.62 + frac * 0.31;
      lp1 = lp1 * alpha + white * (1 - alpha);
      lp2 = lp2 * (alpha * 0.92) + lp1 * (1 - alpha * 0.92);
      data[i] = lp2 * env * 0.62;
    }
    // Inject subtle decorrelated early hall reflections
    for (let tIdx = 0; tIdx < earlyTaps.length; tIdx++) {
      const [sec, gain] = earlyTaps[tIdx];
      const idx = Math.floor((sec + ch * 0.0028) * rate);
      if (idx > 0 && idx < length) {
        data[idx] += gain * (ch === 0 ? 1 : -0.92) * 0.42;
      }
    }
  }
  return impulse;
}

/** 简易 radix-2 FFT（原地，长度必须为 2 的幂） */
function fftInPlace(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len >> 1; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + (len >> 1)] * cr - im[i + k + (len >> 1)] * ci;
        const vi = re[i + k + (len >> 1)] * ci + im[i + k + (len >> 1)] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + (len >> 1)] = ur - vr;
        im[i + k + (len >> 1)] = ui - vi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * 提取原始音频的长期平均频谱 + 响度曲线 + 立体声/峰值统计。
 * 这是整条母带链的"目标"，决定了 EQ 与宽度。
 */
export function analyzeSourceTone(
  channels: Float32Array[],
  sampleRate: number,
  options: { fftSize?: number; hopSize?: number; loudnessHopSec?: number } = {}
): SourceToneProfile {
  const fftSize = options.fftSize ?? 8192;
  const hopSize = options.hopSize ?? 4096;
  const loudnessHopSec = options.loudnessHopSec ?? 0.25;

  const numCh = channels.length;
  const frameCount = numCh > 0 ? channels[0].length : 0;
  if (frameCount === 0) {
    return emptyProfile();
  }

  // 单声道下混（保留满量程）
  const mono = new Float32Array(frameCount);
  for (let ch = 0; ch < numCh; ch++) {
    const src = channels[ch];
    for (let i = 0; i < frameCount; i++) mono[i] += src[i] / numCh;
  }

  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));

  const acc = new Float64Array(fftSize / 2 + 1);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  let frames = 0;
  // 逐声道算功率谱再按声道平均。不要先把左右相加再分析：
  // 立体声展宽/相位处理会让 L/R 在中频相位相反，直接相加会把能量抵消掉，
  // 量出来的频谱就会莫名"发暗"。
  for (let start = 0; start + fftSize <= frameCount; start += hopSize) {
    for (let ch = 0; ch < numCh; ch++) {
      const src = channels[ch];
      for (let i = 0; i < fftSize; i++) {
        re[i] = src[start + i] * win[i];
        im[i] = 0;
      }
      fftInPlace(re, im);
      for (let k = 0; k <= fftSize / 2; k++) {
        acc[k] += (re[k] * re[k] + im[k] * im[k]) / numCh;
      }
    }
    frames++;
  }
  if (frames === 0) return emptyProfile();

  const binHz = sampleRate / fftSize;
  const maxBin = fftSize / 2;

  const bands: ToneBandLevel[] = [];
  let ref = 0;
  const rawBand: number[] = [];
  for (const hz of TONE_BAND_CENTERS) {
    const lo = hz / Math.pow(2, 1 / 6);
    const hi = hz * Math.pow(2, 1 / 6);
    const k0 = Math.max(1, Math.floor(lo / binHz));
    const k1 = Math.min(maxBin, Math.ceil(hi / binHz));
    let sum = 0;
    let n = 0;
    for (let k = k0; k <= k1; k++) {
      sum += acc[k];
      n++;
    }
    const power = n > 0 ? sum / n : 1e-20;
    rawBand.push(power);
    if (power > ref) ref = power;
  }
  ref = Math.max(ref, 1e-20);
  for (let b = 0; b < BAND_COUNT; b++) {
    bands.push({ hz: TONE_BAND_CENTERS[b], db: 10 * Math.log10(Math.max(1e-14, rawBand[b] / ref)) });
  }

  // ---- 响度曲线
  const hop = Math.max(256, Math.round(sampleRate * loudnessHopSec));
  const loudnessCurveDb: number[] = [];
  for (let start = 0; start + hop <= frameCount; start += hop) {
    let sum = 0;
    for (let i = start; i < start + hop; i++) sum += mono[i] * mono[i];
    const rms = Math.sqrt(sum / hop);
    loudnessCurveDb.push(20 * Math.log10(Math.max(1e-9, rms)));
  }
  const sorted = [...loudnessCurveDb].sort((a, b) => a - b);
  const median = sorted.length > 0 ? sorted[sorted.length >> 1] : -60;
  const p05 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.05)] : -60;
  const p95 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.95)] : -60;
  const centered = loudnessCurveDb.map((v) => clamp(v - median, -24, 18));

  // ---- 峰值 / RMS / 动态
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < frameCount; i++) {
    const a = Math.abs(mono[i]);
    if (a > peak) peak = a;
    sumSq += mono[i] * mono[i];
  }
  const rms = Math.sqrt(sumSq / frameCount);
  const peakDb = 20 * Math.log10(Math.max(1e-9, peak));
  const rmsDb = 20 * Math.log10(Math.max(1e-9, rms));
  const crestDb = peakDb - rmsDb;

  // ---- 立体声宽度
  let corr = 1;
  let sideMidRatio = 0;
  if (numCh >= 2) {
    const L = channels[0];
    const R = channels[1];
    let sLR = 0;
    let sLL = 0;
    let sRR = 0;
    let sMid = 0;
    let sSide = 0;
    const step = Math.max(1, Math.floor(frameCount / 400000));
    let cnt = 0;
    for (let i = 0; i < frameCount; i += step) {
      const l = L[i];
      const r = R[i];
      sLR += l * r;
      sLL += l * l;
      sRR += r * r;
      const m = (l + r) * 0.5;
      const s = (l - r) * 0.5;
      sMid += m * m;
      sSide += s * s;
      cnt++;
    }
    corr = clamp(sLR / Math.sqrt(Math.max(1e-20, sLL * sRR)), -1, 1);
    sideMidRatio = Math.sqrt(sSide / Math.max(1e-20, sMid));
    void cnt;
  }

  // ---- 质心 / 高频占比 / 有效带宽
  let num = 0;
  let den = 0;
  let highEnergy = 0;
  let totalEnergy = 0;
  for (let k = 1; k <= maxBin; k++) {
    const f = k * binHz;
    const p = acc[k];
    num += f * p;
    den += p;
    totalEnergy += p;
    if (f > 4000) highEnergy += p;
  }
  const centroidHz = den > 0 ? num / den : 0;
  const highBandRatio = totalEnergy > 0 ? highEnergy / totalEnergy : 0;

  let effectiveBandLimitHz = 0;
  for (let b = 0; b < BAND_COUNT; b++) {
    if (bands[b].db > -30) effectiveBandLimitHz = TONE_BAND_CENTERS[b];
  }

  return {
    bands,
    loudnessCurveDb: centered,
    loudnessHopSec,
    loudnessRangeDb: Math.max(0, p95 - p05),
    crestDb,
    peakDb,
    rmsDb,
    stereoCorrelation: corr,
    sideMidRatio,
    centroidHz,
    highBandRatio,
    effectiveBandLimitHz,
  };
}

function emptyProfile(): SourceToneProfile {
  return {
    bands: TONE_BAND_CENTERS.map((hz) => ({ hz, db: 0 })),
    loudnessCurveDb: [],
    loudnessHopSec: 0.25,
    loudnessRangeDb: 0,
    crestDb: 12,
    peakDb: -6,
    rmsDb: -18,
    stereoCorrelation: 1,
    sideMidRatio: 0,
    centroidHz: 1000,
    highBandRatio: 0.02,
    effectiveBandLimitHz: 8000,
  };
}

/** 把连续频段合并成 14 个 EQ 滤波器节点（相邻三段一组，超出范围自行忽略） */
const EQ_GROUP_BANDS: number[][] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [8, 9],
  [10, 11],
  [12, 13],
  [14, 15],
  [16, 17],
  [18, 19],
  [20, 21],
  [22, 23],
  [24, 25],
  [26],
];

/**
 * 由"目标频谱 − 当前频谱"求多段 EQ 增益。
 * @param targetDb 目标（原始音频）34 段 dB
 * @param currentDb 当前（合成器渲染）34 段 dB
 * @param strength 修正强度 0..1，1 = 完全追平
 */
export function computeMatchedEqBands(
  targetDb: number[],
  currentDb: number[],
  strength = 0.9,
  maxGainDb = 15
): MasteringBand[] {
  const diff: number[] = new Array(BAND_COUNT).fill(0);
  for (let b = 0; b < BAND_COUNT; b++) {
    const t = targetDb[b] ?? 0;
    const c = currentDb[b] ?? 0;
    // 两侧任意一侧低于 -110 dB 说明这个频段根本没有有效数据（例如源采样率不够），跳过修正
    if (t < -110 || c < -110) {
      diff[b] = 0;
      continue;
    }
    diff[b] = clamp((t - c) * strength, -maxGainDb, maxGainDb);
  }
  // 3 点平滑，避免窄带 EQ 产生"筑坝"式的相位失真
  const smooth = new Array<number>(BAND_COUNT).fill(0);
  for (let b = 0; b < BAND_COUNT; b++) {
    const l = diff[Math.max(0, b - 1)];
    const c = diff[b];
    const r = diff[Math.min(BAND_COUNT - 1, b + 1)];
    smooth[b] = (l + 2 * c + r) / 4;
  }

  const out: MasteringBand[] = [];
  EQ_GROUP_BANDS.forEach((idxs, gi) => {
    let sum = 0;
    let wsum = 0;
    for (const i of idxs) {
      // 高频段权重要低一些，避免把空气感削得过分
      const w = i >= 22 ? 0.6 : 1;
      sum += smooth[i] * w;
      wsum += w;
    }
    if (wsum === 0) return;
    const gainDb = sum / wsum;
    if (Math.abs(gainDb) < 0.8) return;
    const hzList = idxs.map((i) => TONE_BAND_CENTERS[i]);
    const center = Math.sqrt(hzList[0] * hzList[hzList.length - 1]);
    out.push({
      hz: Math.round(center),
      gainDb: Math.round(gainDb * 10) / 10,
      q: gi >= 12 ? 1.1 : 1.35,
    });
  });
  return out;
}

/** 用内置合成器基线预算出母带参数（不渲染，秒级返回） */
export function buildMasteringFromProfile(
  profile: SourceToneProfile,
  options: { strength?: number; targetSideMidRatio?: number } = {}
): MasteringSettings {
  // 0.7 的强度是刻意的：把 >8 kHz 那 20~30 dB 的过量高频压下去是刚需，
  // 但追得太满会把中频一起拖暗，听感反而更假。
  const strength = options.strength ?? 0.7;
  const targetDb = profile.bands.map((b) => b.db);
  const rawEq = computeMatchedEqBands(targetDb, SYNTH_REFERENCE_LTAS_DB, strength, 14);
  // 中频（人声/旋律的"存在感"区）只做轻微修正：
  // 这里的增益最容易被判断错，修得猛一点就会从"太亮"翻成"太闷"。
  const eqBands = rawEq.map((band) => {
    if (band.hz >= 250 && band.hz <= 7000) {
      return { ...band, gainDb: clamp(band.gainDb, -6, 4) };
    }
    return band;
  });

  // 立体声：把渲染结果的 side/mid 拉到原曲水平，但不超过 2.2 倍（避免相位问题）
  const desiredWidth = clamp(profile.sideMidRatio, 0, 1.4);
  const width = clamp(0.35 + desiredWidth * 1.25, 0.6, 2.2);

  // 低切：原曲几乎没有 40 Hz 以下内容时，切掉合成器多余的次低频轰鸣
  const lowBand = profile.bands[0]?.db ?? -12;
  const lowCutHz = lowBand < -18 ? 55 : lowBand < -10 ? 42 : 30;

  // 输出增益：实测路径会按真实渲染峰值覆盖这里；参考路径先保持中性
  const outputGainDb = 0;

  const base: MasteringSettings = {
    eqBands,
    lowCutHz,
    width,
    loudnessCurveDb: profile.loudnessCurveDb.map((v) => Math.round(v * 2) / 2),
    loudnessHopSec: profile.loudnessHopSec,
    loudnessDepth: clamp((profile.loudnessRangeDb - 3) / 22, 0, 0.85),
    outputGainDb,
    limiterCeilingDb: -1.5,
    source: 'reference',
  };
  return base;
}

/**
 * 按音高分布把音符铺到左右两侧，补齐原曲的立体声宽度。
 * 合成器默认几乎全是单声道（side/mid ≈ 0.06），而真实混音通常在 0.3~0.9。
 * targetWidth = settings.width，1 表示不展开。
 */
export function spreadPan(basePan: number, midi: number, targetWidth: number): number {
  const amount = clamp((targetWidth - 1) / 1.2, 0, 1);
  if (amount <= 0.02) return clamp(basePan, -1, 1);
  const pitchPan = clamp((midi - 60) / 22, -1, 1) * amount * 0.85;
  return clamp(basePan + pitchPan, -1, 1);
}

/**
 * 最终安全软削：0.92 以下完全线性，之后用 tanh 平滑逼近 ceiling。
 * 正常电平下这条曲线是恒等映射，不会染音色；只有真的过载时才起作用。
 */
function makeSafetyCurve(knee: number, ceiling: number): Float32Array<ArrayBuffer> {
  const n = 4096;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const a = Math.abs(x);
    const sign = x < 0 ? -1 : 1;
    let y: number;
    if (a <= knee) {
      y = a;
    } else {
      const over = (a - knee) / (1 - knee);
      y = knee + (ceiling - knee) * Math.tanh(over * 1.6);
    }
    curve[i] = sign * Math.min(ceiling, y);
  }
  return curve;
}

/** 一条软限幅曲线：线性到 0.86 之后平滑压缩到 ceiling */
function makeSoftLimitCurve(ceiling: number): Float32Array<ArrayBuffer> {
  const n = 4096;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const knee = 0.62;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    const a = Math.abs(x);
    const sign = x < 0 ? -1 : 1;
    let y: number;
    if (a <= knee) {
      y = a;
    } else {
      const over = (a - knee) / (1 - knee);
      y = knee + (1 - knee) * Math.tanh(over * 1.25) * ((ceiling - knee) / (1 - knee) + 0.02);
    }
    curve[i] = sign * Math.min(ceiling, y);
  }
  return curve;
}

/**
 * 构建母带处理链。
 * 节点顺序：dynamics → lowCut → EQ×N → 高架 → 软限幅 → M/S 展宽+去相关 → output → 安全软削
 */
export function createMasteringChain(
  ctx: BaseAudioContext,
  settings: MasteringSettings
): MasteringChain {
  const nodes: AudioNode[] = [];

  const dynamicsGain = ctx.createGain();
  dynamicsGain.gain.value = 1;

  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.frequency.value = Math.max(20, Math.min(120, settings.lowCutHz || 30));
  lowCut.Q.value = 0.707;

  let head: AudioNode = dynamicsGain;
  nodes.push(dynamicsGain, lowCut);
  head.connect(lowCut);
  head = lowCut;

  // 多段 EQ：把合成器的频谱形状拉到原曲的形状上
  for (const band of settings.eqBands) {
    if (Math.abs(band.gainDb) < 0.5) continue;
    const f = ctx.createBiquadFilter();
    f.type = 'peaking';
    f.frequency.value = clamp(band.hz, 30, Math.min(18000, ctx.sampleRate * 0.47));
    f.Q.value = clamp(band.q || 1.3, 0.4, 4);
    f.gain.value = clamp(band.gainDb, -20, 20);
    head.connect(f);
    head = f;
    nodes.push(f);
  }

  // 极高频保险：原曲明显缺空气感时再补一条高架衰减
  const topTarget = settings.eqBands.reduce((m, b) => (b.hz >= 8000 ? Math.min(m, b.gainDb) : m), 0);
  if (topTarget < -4) {
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = Math.min(10000, ctx.sampleRate * 0.45);
    shelf.gain.value = clamp(topTarget + 3, -14, 0);
    head.connect(shelf);
    head = shelf;
    nodes.push(shelf);
  }

  // 软限幅（放在 EQ 之后：EQ 抬起来的峰值先被收住，才不会在末端削波）
  const limiter = ctx.createWaveShaper();
  limiter.curve = makeSoftLimitCurve(clamp(dbToAmp(settings.limiterCeilingDb ?? -1.5), 0.5, 0.99));
  limiter.oversample = '2x';
  head.connect(limiter);
  head = limiter;
  nodes.push(limiter);

  // M/S 展宽（先做"去相关"再放大 side，否则单声道素材怎么放大都还是单声道）
  const width = clamp(settings.width ?? 1, 0.2, 2.4);
  let tail: AudioNode = limiter;
  if (Math.abs(width - 1) > 0.02 && typeof ctx.createChannelSplitter === 'function') {
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const midFromL = ctx.createGain();
    const midFromR = ctx.createGain();
    const sideFromL = ctx.createGain();
    const sideFromR = ctx.createGain();
    const midOut = ctx.createGain();
    const sidePos = ctx.createGain();
    const sideNeg = ctx.createGain();

    midFromL.gain.value = 0.5;
    midFromR.gain.value = 0.5;
    sideFromL.gain.value = 0.5;
    sideFromR.gain.value = -0.5;
    midOut.gain.value = 1;
    sidePos.gain.value = width * 0.5;
    sideNeg.gain.value = -width * 0.5;

    const midSum = ctx.createGain();
    const sideSum = ctx.createGain();
    const sideBus = ctx.createGain();
    const sidePosSide = ctx.createGain();
    const sideNegSide = ctx.createGain();
    sidePosSide.gain.value = 1;
    sideNegSide.gain.value = -1;

    mirrorConnect(limiter, splitter);
    splitter.connect(midFromL, 0);
    splitter.connect(midFromR, 1);
    splitter.connect(sideFromL, 0);
    splitter.connect(sideFromR, 1);
    midFromL.connect(midSum);
    midFromR.connect(midSum);
    sideFromL.connect(sideBus);
    sideFromR.connect(sideBus);
    sideBus.connect(sideSum);

    // 去相关：把 mid 高通后延迟一小段分别混入左右（Haas 效应）。
    // 低频保持完全相干，避免把底鼓/贝斯做成"两坨"。
    const spreadAmt = clamp(0.12 + (width - 1) * 0.34, 0, 0.5);
    if (spreadAmt > 0.02) {
      const dL = ctx.createDelay(0.05);
      const dR = ctx.createDelay(0.05);
      dL.delayTime.value = 0.0111;
      dR.delayTime.value = 0.0173;
      const gL = ctx.createGain();
      const gR = ctx.createGain();
      gL.gain.value = spreadAmt * 0.55;
      gR.gain.value = spreadAmt * 0.55;
      const hpL = ctx.createBiquadFilter();
      const hpR = ctx.createBiquadFilter();
      hpL.type = 'highpass';
      hpR.type = 'highpass';
      hpL.frequency.value = 420;
      hpR.frequency.value = 520;
      const lpL = ctx.createBiquadFilter();
      const lpR = ctx.createBiquadFilter();
      lpL.type = 'lowpass';
      lpL.frequency.value = 7800;
      lpR.type = 'lowpass';
      lpR.frequency.value = 7200;
      midSum.connect(hpL);
      midSum.connect(hpR);
      hpL.connect(dL);
      hpR.connect(dR);
      dL.connect(lpL);
      dR.connect(lpR);
      lpL.connect(gL);
      lpR.connect(gR);
      gL.connect(sidePosSide);
      gR.connect(sideNegSide);
      nodes.push(dL, dR, gL, gR, hpL, hpR, lpL, lpR);
    }

    midSum.connect(midOut);
    sideSum.connect(sidePos);
    sideSum.connect(sideNeg);

    midOut.connect(merger, 0, 0);
    midOut.connect(merger, 0, 1);
    sidePos.connect(merger, 0, 0);
    sideNeg.connect(merger, 0, 1);
    sidePosSide.connect(merger, 0, 0);
    sideNegSide.connect(merger, 0, 1);

    tail = merger;
    nodes.push(
      splitter,
      merger,
      midFromL,
      midFromR,
      sideFromL,
      sideFromR,
      midSum,
      sideSum,
      sideBus,
      sidePosSide,
      sideNegSide,
      midOut,
      sidePos,
      sideNeg
    );
  }

  let post: AudioNode = tail;
  void post;

  const output = ctx.createGain();
  output.gain.value = dbToAmp(settings.outputGainDb ?? 0);
  tail.connect(output);
  nodes.push(output);

  // 最后一道保险：只在接近满刻度时轻微软削，正常电平完全透明
  const safety = ctx.createWaveShaper();
  safety.curve = makeSafetyCurve(0.92, 0.999);
  safety.oversample = '2x';
  output.connect(safety);
  nodes.push(safety);

  return {
    input: dynamicsGain,
    output: safety,
    dynamicsGain,
    disconnect: () => {
      for (const n of nodes) {
        try {
          n.disconnect();
        } catch {
          // 已断开
        }
      }
    },
  };
}

function mirrorConnect(src: AudioNode, dst: AudioNode) {
  src.connect(dst);
}

/**
 * 把母带响度曲线按"归一化进度"映射成增益自动化。
 * 与 `applySourceDynamics` 用同一套映射，力度与总线起伏才是一致的。
 */
export function scheduleLoudnessAutomation(
  param: AudioParam,
  settings: MasteringSettings,
  opts: {
    startTime: number;
    startBeat: number;
    secPerBeat: number;
    /** 工程总拍数，用来把拍位归一化成 0..1 进度 */
    totalBeats: number;
    /** 自动化采样步长（秒） */
    stepSec?: number;
  }
) {
  const curve = settings.loudnessCurveDb;
  const depth = clamp(settings.loudnessDepth ?? 0, 0, 1);
  try {
    param.cancelScheduledValues(opts.startTime);
  } catch {
    // ignore
  }
  param.setValueAtTime(1, opts.startTime);
  if (!curve.length || depth <= 0.01) return;

  const step = opts.stepSec ?? 0.2;
  const totalBeats = Math.max(1, opts.totalBeats || 1);
  const totalSec = Math.max(0.1, (totalBeats - opts.startBeat) * opts.secPerBeat);
  const hopSec = settings.loudnessHopSec > 0 ? settings.loudnessHopSec : 0.25;
  const offsetSec = Math.max(0, settings.sourceOffsetSec ?? 0);

  for (let t = 0; t <= totalSec; t += step) {
    const beat = opts.startBeat + t / opts.secPerBeat;
    const realSec = offsetSec + beat * opts.secPerBeat;
    const idx = clamp(Math.floor(realSec / hopSec), 0, curve.length - 1);
    const gain = dbToAmp(curve[idx] * depth);
    try {
      param.linearRampToValueAtTime(gain, opts.startTime + t);
    } catch {
      return;
    }
  }
}

// ---------------------------------------------------------------------
// 实测校准：先离线渲染一小段"蒙太奇"，量出合成器真实的 LTAS，
// 再算出真正贴合原曲的 EQ（比查表更准，且自动适配新增乐器）。
// ---------------------------------------------------------------------

export function extractLtasBands(channels: Float32Array[], sampleRate: number): number[] {
  const profile = analyzeSourceTone(channels, sampleRate, { fftSize: 8192, hopSize: 4096 });
  return profile.bands.map((b) => b.db);
}

export interface MontageSegment {
  startBeat: number;
  endBeat: number;
}

/**
 * 从工程里挑出多段高能量且有音符的区间作为校准"蒙太奇"：
 * 1. 自动跳过静音/空轨区间（noteEnergy <= 0 不入选）；
 * 2. 结合音符密度与真实时间对齐的原曲响度曲线加权，按活跃区间均匀分桶，确保覆盖前/中/副歌多段落。
 */
export function pickMontageSegments(
  project: ScoreProject,
  seconds: number,
  loudness?: number[],
  loudnessHopSec = 0.25,
  sourceOffsetSec = 0
): MontageSegment[] {
  const secPerBeat = 60 / Math.max(45, project.bpm || 110);
  const totalBeats = projectLengthBeats(project);
  if (totalBeats <= 0) return [];

  const maxSegments = Math.max(1, Math.min(5, Math.round(seconds / 1.8)));
  const segBeats = Math.max(2, Math.min(8, seconds / maxSegments / secPerBeat));

  const activeNotes: { startBeat: number; endBeat: number; weight: number }[] = [];
  for (const track of project.tracks) {
    if (track.muted || !track.notes.length) continue;
    if (!INSTRUMENT_MAP[track.instrument]) continue;
    const vol = Math.max(0.15, track.volume ?? 0.8);
    for (const note of track.notes) {
      activeNotes.push({
        startBeat: note.startBeat,
        endBeat: note.startBeat + Math.max(0.25, note.durationBeats),
        weight: Math.max(0.1, note.velocity) * vol,
      });
    }
  }
  if (activeNotes.length === 0) return [];

  if (totalBeats <= segBeats * 1.35) {
    return [{ startBeat: 0, endBeat: totalBeats }];
  }

  const hopSec = loudnessHopSec > 0 ? loudnessHopSec : 0.25;
  const offsetSec = Math.max(0, sourceOffsetSec || 0);
  const stepBeats = Math.max(1, segBeats * 0.5);
  const candidates: { startBeat: number; endBeat: number; score: number }[] = [];

  for (let start = 0; start < totalBeats - 0.5; start += stepBeats) {
    const end = Math.min(totalBeats, start + segBeats);
    const span = Math.max(0.5, end - start);
    let noteEnergy = 0;
    for (const n of activeNotes) {
      if (n.startBeat < end && n.endBeat > start) {
        const overlap = Math.min(end, n.endBeat) - Math.max(start, n.startBeat);
        noteEnergy += n.weight * Math.min(1, overlap / (span * 0.4));
      }
    }
    if (noteEnergy <= 0.02) continue;

    let loudnessWeight = 1;
    if (loudness && loudness.length > 0) {
      const realStart = offsetSec + start * secPerBeat;
      const realEnd = offsetSec + end * secPerBeat;
      const idx0 = clamp(Math.floor(realStart / hopSec), 0, loudness.length - 1);
      const idx1 = clamp(Math.floor(realEnd / hopSec), idx0, loudness.length - 1);
      let dbSum = 0;
      for (let k = idx0; k <= idx1; k++) dbSum += loudness[k];
      const avgDb = dbSum / (idx1 - idx0 + 1);
      loudnessWeight = 0.45 + 0.55 * clamp((avgDb + 24) / 36, 0, 1);
    }

    candidates.push({ startBeat: start, endBeat: end, score: noteEnergy * loudnessWeight });
  }

  if (candidates.length === 0) return [];

  const activeMin = candidates[0].startBeat;
  const activeMax = candidates[candidates.length - 1].endBeat;
  const activeSpan = Math.max(segBeats, activeMax - activeMin);
  const bucketCount = Math.min(maxSegments, candidates.length);
  const chosen: MontageSegment[] = [];
  const used = new Set<number>();

  const overlapsChosen = (c: MontageSegment) =>
    chosen.some((s) => c.startBeat < s.endBeat - 0.1 && c.endBeat > s.startBeat + 0.1);

  for (let b = 0; b < bucketCount; b++) {
    const bStart = activeMin + (b / bucketCount) * activeSpan;
    const bEnd = activeMin + ((b + 1) / bucketCount) * activeSpan;
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < candidates.length; i++) {
      if (used.has(i)) continue;
      const c = candidates[i];
      const center = (c.startBeat + c.endBeat) * 0.5;
      if (center < bStart || center > bEnd) continue;
      if (overlapsChosen(c)) continue;
      if (c.score > bestScore) {
        bestScore = c.score;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx);
      chosen.push({ startBeat: candidates[bestIdx].startBeat, endBeat: candidates[bestIdx].endBeat });
    }
  }

  if (chosen.length < bucketCount) {
    const ranked = candidates
      .map((c, idx) => ({ c, idx }))
      .sort((a, b) => b.c.score - a.c.score);
    for (const { c, idx } of ranked) {
      if (chosen.length >= bucketCount) break;
      if (used.has(idx) || overlapsChosen(c)) continue;
      used.add(idx);
      chosen.push({ startBeat: c.startBeat, endBeat: c.endBeat });
    }
  }

  chosen.sort((a, b) => a.startBeat - b.startBeat);

  // Cap cumulative rendered montage duration cleanly around `seconds`
  const maxBeatsBudget = Math.max(segBeats, (seconds + 0.5) / secPerBeat);
  const out: MontageSegment[] = [];
  let accBeats = 0;
  for (const seg of chosen) {
    const len = seg.endBeat - seg.startBeat;
    if (out.length > 0 && accBeats + len > maxBeatsBudget) break;
    out.push(seg);
    accBeats += len;
  }
  return out;
}

/** 工程实际长度（拍） */
function projectLengthBeats(project: ScoreProject): number {
  let maxBeat = 0;
  for (const track of project.tracks) {
    for (const note of track.notes) {
      const end = note.startBeat + Math.max(0.25, note.durationBeats);
      if (end > maxBeat) maxBeat = end;
    }
  }
  return maxBeat;
}

export interface MontageMeasurement {
  ltas: number[];
  peak: number;
  rms: number;
}

type OfflineCtor = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

let injectedOfflineCtor: OfflineCtor | null = null;

/**
 * 允许测试/Node 侧注入 OfflineAudioContext 实现（浏览器里默认用全局的）。
 */
export function setOfflineContextCtor(ctor: OfflineCtor | null) {
  injectedOfflineCtor = ctor;
}

function resolveOfflineCtor(): OfflineCtor | null {
  if (injectedOfflineCtor) return injectedOfflineCtor;
  if (typeof OfflineAudioContext !== 'undefined') return OfflineAudioContext as unknown as OfflineCtor;
  return null;
}

/**
 * 离线渲染工程的一小段并量测 LTAS / 峰值 / RMS。
 * 返回 null 表示环境不支持 OfflineAudioContext（例如某些测试环境）。
 */
export async function measureProjectMontage(
  project: ScoreProject,
  options: {
    seconds?: number;
    sampleRate?: number;
    width?: number;
    /** 传入母带参数时会把整条链（限幅/展宽/EQ）一起渲染，量到的是最终听感 */
    settings?: MasteringSettings;
    /** 原曲响度曲线：用来挑最响且有音符的段落做校准，比均匀取样更有代表性 */
    loudnessCurve?: number[];
    loudnessHopSec?: number;
    sourceOffsetSec?: number;
  } = {}
): Promise<MontageMeasurement | null> {
  const OfflineCtorResolved = resolveOfflineCtor();
  if (!OfflineCtorResolved) return null;

  const sampleRate = options.sampleRate ?? 32000;
  const seconds = options.seconds ?? 8;
  const secPerBeat = 60 / Math.max(45, project.bpm || 110);
  const segments = pickMontageSegments(
    project,
    seconds,
    options.loudnessCurve,
    options.loudnessHopSec ?? project.mastering?.loudnessHopSec ?? 0.25,
    options.sourceOffsetSec ?? project.mastering?.sourceOffsetSec ?? 0
  );
  if (segments.length === 0) return null;

  const totalSec = segments.reduce((s, seg) => s + (seg.endBeat - seg.startBeat) * secPerBeat, 0) + 0.4;
  // 双声道：M/S 展宽与声像只有立体声才成立
  const ctx = new OfflineCtorResolved(2, Math.ceil(totalSec * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.85;

  // 与实时引擎同样的混响支路，否则量到的频谱会漏掉混响带来的一大截高频
  const reverb = ctx.createConvolver();
  reverb.buffer = createConcertHallImpulse(ctx, 1.8, 2.8);
  const reverbReturn = ctx.createGain();
  reverbReturn.gain.value = 0.4;
  reverb.connect(reverbReturn);

  // 测量时输出增益归零（否则峰/响度会被裁到无法比较）
  const chain = options.settings
    ? createMasteringChain(ctx, { ...options.settings, outputGainDb: 0 })
    : null;
  if (chain) {
    master.connect(chain.input);
    reverbReturn.connect(chain.input);
    chain.output.connect(ctx.destination);
  } else {
    master.connect(ctx.destination);
    reverbReturn.connect(ctx.destination);
  }

  let cursor = 0;
  for (const seg of segments) {
    for (const track of project.tracks) {
      if (track.muted || !track.notes.length) continue;
      if (!INSTRUMENT_MAP[track.instrument]) continue;
      const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
      for (const note of track.notes) {
        if (note.startBeat < seg.startBeat || note.startBeat >= seg.endBeat) continue;
        const offset = cursor + (note.startBeat - seg.startBeat) * secPerBeat;
        scheduleInstrumentNote(ctx, master, reverb, {
          instrument: track.instrument as InstrumentId,
          midi: Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose))),
          startTime: Math.max(0, offset),
          durationSec: Math.max(0.08, note.durationBeats * secPerBeat),
          velocity: note.velocity,
          volume: track.volume,
          pan: spreadPan(
            track.pan,
            note.midi + (isDrum ? 0 : track.transpose),
            options.width ?? project.mastering?.width ?? 1
          ),
        });
      }
    }
    cursor += (seg.endBeat - seg.startBeat) * secPerBeat;
  }

  const rendered = await ctx.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < left.length; i++) {
    const a = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (a > peak) peak = a;
    const m = (left[i] + right[i]) * 0.5;
    sumSq += m * m;
  }
  const channelsForLtas = rendered.numberOfChannels > 1 ? [left, right] : [left];
  return {
    ltas: extractLtasBands(channelsForLtas, sampleRate),
    peak,
    rms: Math.sqrt(sumSq / Math.max(1, left.length)),
  };
}

/**
 * 生成母带参数。
 *
 * 当启用 `{ measure: true }` 且环境支持 OfflineAudioContext 时，先离线渲染一小段"蒙太奇"
 * （以平直 EQ 测出所选乐器组合 + 混响 + 展宽 + 限幅后的真实频谱），再用单轮实测差值计算
 * 精准匹配 EQ（中频 250–7000 Hz 钳位至 [-7, +5] dB 防止失真），无 OfflineAudioContext 时
 * 优雅降级为静态平均参考基线。
 */
export async function calibrateMastering(
  project: ScoreProject,
  profile: SourceToneProfile,
  options: { strength?: number; maxSeconds?: number; targetPeakDb?: number; measure?: boolean } = {}
): Promise<MasteringSettings> {
  const sourceOffsetSec = project.mastering?.sourceOffsetSec;
  const base: MasteringSettings = {
    ...buildMasteringFromProfile(profile, options),
    ...(sourceOffsetSec !== undefined ? { sourceOffsetSec } : {}),
  };
  if (options.measure !== true || !resolveOfflineCtor()) return base;
  const targetDb = profile.bands.map((b) => b.db);

  try {
    const measured = await measureProjectMontage(project, {
      seconds: options.maxSeconds ?? 8,
      width: base.width,
      settings: { ...base, eqBands: [], outputGainDb: 0 },
      loudnessCurve: profile.loudnessCurveDb,
      loudnessHopSec: profile.loudnessHopSec,
      sourceOffsetSec,
    });
    if (!measured || measured.rms <= 1e-6) return base;

    const strength = options.strength ?? 0.85;
    const rawEq = computeMatchedEqBands(targetDb, measured.ltas, strength, 14);
    const eqBands = rawEq.map((band) => {
      if (band.hz >= 250 && band.hz <= 7000) {
        return { ...band, gainDb: clamp(band.gainDb, -7, 5) };
      }
      return band;
    });

    let errSum = 0;
    let errCount = 0;
    for (let i = 0; i < measured.ltas.length; i++) {
      if (targetDb[i] > -110 && measured.ltas[i] > -110) {
        errSum += Math.abs(targetDb[i] - measured.ltas[i]);
        errCount++;
      }
    }
    const err = errCount > 0 ? errSum / errCount : 0;

    return {
      ...base,
      eqBands,
      outputGainDb: 0,
      source: 'measured',
      spectralErrorDb: Math.round(err * 10) / 10,
    };
  } catch {
    return base;
  }
}

// 供测试与 UI 展示使用
export function describeMastering(settings: MasteringSettings): string {
  const tag = settings.source === 'measured' ? '实测校准 · ' : '';
  const eq = settings.eqBands
    .map((b) => `${b.hz}Hz ${b.gainDb > 0 ? '+' : ''}${b.gainDb.toFixed(1)}dB`)
    .join(' · ');
  return `${tag}宽度 ×${settings.width.toFixed(2)} · 低频截止 ${settings.lowCutHz}Hz · EQ ${eq || '平坦'}`;
}

/** 把 midi 转成便于校对日志的可读音名（保持与主工程一致的最小实现） */
export function noteLabel(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/**
 * 用原曲的真实响度曲线重写音符力度。
 *
 * 合成器默认力度只看"音高显著度"，导致整首歌从头到尾差不多响；
 * 而真实录音往往是前奏很轻、副歌很满。把原曲响度曲线映射到 velocity，
 * 回放时的强弱起伏就会跟着原曲走，这是"听起来像"的关键一环。
 *
 * 映射用的是"归一化进度"而不是绝对对拍：扒谱出来的拍网格和原曲难免有
 * 一点点速度漂移，长曲子按绝对拍对齐会越走越偏，按相对进度则始终贴合。
 */
export function applySourceDynamics(
  tracks: Track[],
  profile: SourceToneProfile,
  bpm: number,
  trimStartSec: number,
  blend = 0.55
): Track[] {
  const curve = profile.loudnessCurveDb;
  if (curve.length < 4 || blend <= 0) return tracks;

  let totalBeats = 0;
  for (const track of tracks) {
    for (const note of track.notes) {
      const end = note.startBeat + Math.max(0.25, note.durationBeats);
      if (end > totalBeats) totalBeats = end;
    }
  }
  if (totalBeats <= 0) return tracks;

  const sorted = [...curve].sort((a, b) => a - b);
  const p10 = sorted[Math.floor(sorted.length * 0.1)];
  const p90 = sorted[Math.floor(sorted.length * 0.9)];
  const span = Math.max(4, p90 - p10);
  const secPerBeat = 60 / Math.max(30, bpm || 110);
  const hopSec = profile.loudnessHopSec > 0 ? profile.loudnessHopSec : 0.25;
  const offsetSec = Math.max(0, trimStartSec || 0);

  return tracks.map((track) => {
    if (track.kind === 'audio' || track.notes.length === 0) return track;
    const notes = track.notes.map((note) => {
      const realSec = offsetSec + note.startBeat * secPerBeat;
      const idx = clamp(Math.floor(realSec / hopSec), 0, curve.length - 1);
      const norm = clamp((curve[idx] - p10) / span, 0, 1);
      // 目标力度：最轻 0.34，最响 1.0
      const target = 0.34 + norm * 0.66;
      const mixed = note.velocity * (1 - blend) + target * blend;
      return { ...note, velocity: clamp(mixed, 0.22, 1) };
    });
    return { ...track, notes };
  });
}

/** 音名 → 频率（导出给测量脚本用） */
export function midiFreq(midi: number): number {
  return midiToFreq(midi);
}

/**
 * 给已有扒谱结果补上音色画像与母带参数（幂等：已有画像时原样返回）。
 * 神经引擎与 DSP 引擎共用这一步，保证两条链路输出一致。
 */
export function attachToneProfile(
  result: TranscriptionResult,
  profile: SourceToneProfile
): TranscriptionResult {
  if (result.meta.toneProfile) return result;
  const project = result.project;
  const trim = result.meta.audioTrimStartSec ?? 0;
  const tracks = applySourceDynamics(project.tracks, profile, project.bpm, trim);
  const mastering = { ...buildMasteringFromProfile(profile), sourceOffsetSec: trim };
  return {
    project: { ...project, tracks, mastering, toneProfile: profile },
    meta: {
      ...result.meta,
      toneProfile: profile,
      masteringSummary: describeMastering(mastering),
    },
  };
}

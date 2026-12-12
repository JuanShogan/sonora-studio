import { INSTRUMENT_MAP } from '../data/instruments';
import { InstrumentId, ScoreProject, Track } from '../types/music';
import { getScoreTotalBeats } from '../utils/musicTheory';
import { encodeAudioBufferToWav } from '../utils/wavEncoder';
import { clipPlaybackWindow, getAudioClipBuffer, projectEndBeat } from './audioClip';
import { LiveNoteHandle, scheduleInstrumentNote } from './instrumentSynth';
import {
  createConcertHallImpulse,
  createMasteringChain,
  MasteringChain,
  scheduleLoudnessAutomation,
  spreadPan,
} from './toneMatch';

export interface PlaybackStateSnapshot {
  isPlaying: boolean;
  currentBeat: number;
  activeNotesByTrack: Record<string, number[]>; // trackId -> sounding MIDI notes
}

type PlaybackListener = (state: PlaybackStateSnapshot) => void;

class SonoraAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private project: ScoreProject | null = null;
  private isPlaying = false;
  private loop = true;
  private metronomeEnabled = false;
  private masterVolume = 0.85;

  private currentBeat = 0;
  private anchorCtxTime = 0;
  private anchorBeat = 0;
  private scheduledUntilBeat = 0;
  private lastMetronomeBeat = -1;

  private schedulerTimer: number | null = null;
  private rafId: number | null = null;
  private listeners = new Set<PlaybackListener>();
  private liveNotes = new Map<string, LiveNoteHandle>();
  private audioNodes: AudioBufferSourceNode[] = [];
  private previewHandles: LiveNoteHandle[] = [];
  private previewAudioNode: AudioBufferSourceNode | null = null;
  private previewStopTimer: number | null = null;
  private previewRafId: number | null = null;
  private mastering: MasteringChain | null = null;
  private masteringKey = '';
  private previewMasteringOverride: ScoreProject | null = null;
  private agcGain: GainNode | null = null;
  private agcCurrent = 1;
  private agcLastMs = 0;
  private agcBuf: Float32Array | null = null;

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -6;
      this.compressor.knee.value = 14;
      this.compressor.ratio.value = 2;
      this.compressor.attack.value = 0.008;
      this.compressor.release.value = 0.24;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createConcertHallImpulse(this.ctx, 2.3, 2.35);

      this.reverbReturn = this.ctx.createGain();
      this.reverbReturn.gain.value = 0.48;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.78;

      this.reverbNode.connect(this.reverbReturn);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
      this.rebuildMixGraph();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * 重建主总线：干声 + 混响返回 → （音色匹配母带链）→ 压缩 → 分析器 → 输出。
   * 有母带参数时插入音色匹配链（多段 EQ / 限幅 / M-S 展宽），否则直连。
   */
  private rebuildMixGraph() {
    if (!this.ctx || !this.masterGain || !this.compressor) return;
    const settings = this.previewMasteringOverride?.mastering ?? this.project?.mastering;
    const key = settings
      ? `${settings.eqBands.map((b) => `${b.hz}:${b.gainDb}`).join(',')}|${settings.width}|${settings.lowCutHz}|${settings.outputGainDb}|${settings.limiterCeilingDb}`
      : 'bypass';
    if (key === this.masteringKey) return;
    this.masteringKey = key;

    if (this.mastering) {
      this.mastering.disconnect();
      this.mastering = null;
    }
    try {
      this.masterGain.disconnect();
    } catch {
      // ignore
    }
    try {
      this.reverbReturn?.disconnect();
    } catch {
      // ignore
    }

    if (settings) {
      const chain = createMasteringChain(this.ctx, settings);
      this.mastering = chain;
      const agc = this.ctx.createGain();
      agc.gain.value = this.agcCurrent;
      this.agcGain = agc;
      this.masterGain.connect(agc);
      agc.connect(chain.input);
      this.reverbReturn?.connect(chain.input);
      chain.output.connect(this.compressor);
    } else {
      this.agcGain = null;
      this.masterGain.connect(this.compressor);
      this.reverbReturn?.connect(this.compressor);
    }
  }

  /**
   * 实时自适应电平：把合成输出的响度慢慢拉齐到原曲的响度。
   *
   * 目标值是「原曲平均响度 + 当前段落的响度起伏」，所以它只修正整体电平偏差，
   * 不会把刚做出来的强弱对比抹平。
   */
  private runAgc(nowMs: number) {
    if (!this.ctx || !this.analyser || !this.agcGain || !this.mastering) return;
    const profile = (this.previewMasteringOverride ?? this.project)?.toneProfile;
    const settings = (this.previewMasteringOverride ?? this.project)?.mastering;
    if (!profile || !settings) return;
    if (nowMs - this.agcLastMs < 320) return;
    this.agcLastMs = nowMs;

    const analyser = this.analyser;
    if (!this.agcBuf || this.agcBuf.length !== analyser.fftSize) {
      this.agcBuf = new Float32Array(analyser.fftSize);
    }
    analyser.getFloatTimeDomainData(this.agcBuf as Float32Array<ArrayBuffer>);
    let sum = 0;
    for (let i = 0; i < this.agcBuf.length; i++) sum += this.agcBuf[i] * this.agcBuf[i];
    const rms = Math.sqrt(sum / this.agcBuf.length);
    if (rms < 1e-4) return;

    // 目标 = 原曲平均 RMS + 当前进度的响度起伏（按真实音频秒数对齐，跳过开头静音）
    const curve = settings.loudnessCurveDb;
    let envelopeDb = 0;
    if (curve.length > 1) {
      const activeProj = this.previewMasteringOverride ?? this.project;
      const secPerBeat = 60 / Math.max(30, activeProj?.bpm ?? 110);
      const hopSec = settings.loudnessHopSec > 0 ? settings.loudnessHopSec : 0.25;
      const realSec = Math.max(0, settings.sourceOffsetSec ?? 0) + this.currentBeat * secPerBeat;
      const idx = Math.max(0, Math.min(curve.length - 1, Math.floor(realSec / hopSec)));
      envelopeDb = curve[idx] * (settings.loudnessDepth ?? 0);
    }
    const targetRms = Math.pow(10, (profile.rmsDb + envelopeDb) / 20);
    const desired = Math.max(0.3, Math.min(2.5, targetRms / rms));
    // 慢速平滑，避免任何可闻的"抽吸"
    this.agcCurrent = this.agcCurrent * 0.85 + desired * 0.15;
    try {
      this.agcGain.gain.setTargetAtTime(this.agcCurrent, this.ctx.currentTime, 0.3);
    } catch {
      // ignore
    }
  }

  /** 按拍位排布母带响度跟随曲线（原曲的强弱起伏） */
  private scheduleMasteringAutomation(fromBeat: number) {
    if (!this.ctx || !this.mastering || !this.project?.mastering) return;
    const param = this.mastering.dynamicsGain.gain;
    const now = this.ctx.currentTime;
    const startTime = Math.max(now, this.anchorCtxTime);
    try {
      scheduleLoudnessAutomation(param, this.project.mastering, {
        startTime,
        startBeat: fromBeat,
        secPerBeat: 60 / this.project.bpm,
        totalBeats: getScoreTotalBeats(this.project.tracks, this.project.timeSignature.numerator),
      });
    } catch {
      // 自动化失败不影响播放
    }
  }

  private clearMasteringAutomation() {
    if (!this.ctx || !this.mastering) return;
    try {
      this.mastering.dynamicsGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.mastering.dynamicsGain.gain.setValueAtTime(1, this.ctx.currentTime);
    } catch {
      // ignore
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public setProject(project: ScoreProject) {
    const oldBpm = this.project?.bpm;
    this.project = project;
    this.rebuildMixGraph();
    if (this.isPlaying && this.ctx && oldBpm && oldBpm !== project.bpm) {
      // Smoothly re-anchor playback clock when BPM changes mid-song
      const elapsedSec = this.ctx.currentTime - this.anchorCtxTime;
      this.anchorBeat = this.anchorBeat + (elapsedSec * oldBpm) / 60;
      this.anchorCtxTime = this.ctx.currentTime;
      this.scheduledUntilBeat = Math.max(this.anchorBeat, this.scheduledUntilBeat);
    }
  }

  public setLoop(enabled: boolean) {
    this.loop = enabled;
  }

  public setMetronome(enabled: boolean) {
    this.metronomeEnabled = enabled;
  }

  public setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1.2, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public subscribe(listener: PlaybackListener): () => void {
    this.listeners.add(listener);
    listener(this.buildSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    const snap = this.buildSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  private buildSnapshot(): PlaybackStateSnapshot {
    const activeNotesByTrack: Record<string, number[]> = {};
    if (this.isPlaying && this.project) {
      const b = this.currentBeat;
      const hasSolo = this.project.tracks.some((t) => t.solo);
      for (const track of this.project.tracks) {
        if (track.muted || (hasSolo && !track.solo)) continue;
        const active: number[] = [];
        const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
        for (const n of track.notes) {
          if (b >= n.startBeat && b < n.startBeat + Math.max(0.15, n.durationBeats)) {
            active.push(n.midi + (isDrum ? 0 : track.transpose));
          }
        }
        if (active.length > 0) {
          activeNotesByTrack[track.id] = active;
        }
      }
    }
    return {
      isPlaying: this.isPlaying,
      currentBeat: this.currentBeat,
      activeNotesByTrack,
    };
  }

  public play(fromBeat?: number) {
    if (!this.project) return;
    const ctx = this.ensureContext();
    if (typeof fromBeat === 'number') {
      this.currentBeat = Math.max(0, fromBeat);
    }
    const totalBeats = projectEndBeat(this.project, getScoreTotalBeats(this.project.tracks, this.project.timeSignature.numerator));
    if (this.currentBeat >= totalBeats - 0.05) {
      this.currentBeat = 0;
    }

    this.isPlaying = true;
    this.anchorBeat = this.currentBeat;
    this.anchorCtxTime = ctx.currentTime + 0.03;
    this.scheduledUntilBeat = this.currentBeat - 0.001;
    this.lastMetronomeBeat = Math.floor(this.currentBeat) - 1;

    this.startLoops();
    this.scheduleAudioClips(this.currentBeat);
    this.scheduleMasteringAutomation(this.currentBeat);
    this.emit();
  }

  public pause() {
    if (!this.isPlaying) return;
    this.updateClock();
    this.isPlaying = false;
    this.stopLoops();
    this.clearMasteringAutomation();
    this.emit();
  }

  public stop() {
    this.isPlaying = false;
    this.currentBeat = 0;
    this.anchorBeat = 0;
    this.stopLoops();
    this.clearMasteringAutomation();
    this.emit();
  }

  public seek(beat: number) {
    this.currentBeat = Math.max(0, beat);
    if (this.isPlaying && this.ctx) {
      this.anchorBeat = this.currentBeat;
      this.anchorCtxTime = this.ctx.currentTime + 0.02;
      this.scheduledUntilBeat = this.currentBeat - 0.001;
      this.lastMetronomeBeat = Math.floor(this.currentBeat) - 1;
      this.scheduleAudioClips(this.currentBeat);
      this.scheduleMasteringAutomation(this.currentBeat);
    }
    this.emit();
  }

  public getCurrentBeat(): number {
    return this.currentBeat;
  }

  private startLoops() {
    this.stopLoops();
    this.scheduleAhead();
    this.schedulerTimer = window.setInterval(() => this.scheduleAhead(), 25);

    const tick = () => {
      if (!this.isPlaying) return;
      this.updateClock();
      this.runAgc(performance.now());
      this.emit();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoops() {
    this.stopAudioClips();
    if (this.schedulerTimer !== null) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateClock() {
    if (!this.ctx || !this.project || !this.isPlaying) return;
    const secPerBeat = 60 / this.project.bpm;
    const elapsedSec = Math.max(0, this.ctx.currentTime - this.anchorCtxTime);
    const totalBeats = projectEndBeat(this.project, getScoreTotalBeats(this.project.tracks, this.project.timeSignature.numerator));
    const nextBeat = this.anchorBeat + elapsedSec / secPerBeat;

    if (nextBeat >= totalBeats) {
      if (this.loop) {
        const wrapped = nextBeat % totalBeats;
        this.currentBeat = wrapped;
        this.anchorBeat = wrapped;
        this.anchorCtxTime = this.ctx.currentTime;
        this.scheduledUntilBeat = wrapped - 0.001;
        this.lastMetronomeBeat = Math.floor(wrapped) - 1;
        this.scheduleAudioClips(wrapped);
        this.scheduleMasteringAutomation(wrapped);
      } else {
        this.currentBeat = 0;
        this.isPlaying = false;
        this.stopLoops();
      }
    } else {
      this.currentBeat = nextBeat;
    }
  }

  /** 结合母带宽度参数给出这条音符最终声像（原曲是宽立体声时把音高铺开到两侧） */
  private notePanFor(project: ScoreProject, track: Track, midi: number): number {
    return spreadPan(track.pan, midi, project.mastering?.width ?? 1);
  }

  private scheduleAhead() {
    if (!this.ctx || !this.project || !this.isPlaying || !this.masterGain) return;
    const secPerBeat = 60 / this.project.bpm;
    const lookaheadSec = 0.14;
    const now = this.ctx.currentTime;
    const totalBeats = projectEndBeat(this.project, getScoreTotalBeats(this.project.tracks, this.project.timeSignature.numerator));

    const windowEndBeat = this.anchorBeat + (now + lookaheadSec - this.anchorCtxTime) / secPerBeat;
    const fromBeat = this.scheduledUntilBeat;
    const toBeat = Math.min(totalBeats, windowEndBeat);
    if (toBeat <= fromBeat) return;

    const hasSolo = this.project.tracks.some((t) => t.solo);

    for (const track of this.project.tracks) {
      if (track.muted || (hasSolo && !track.solo)) continue;
      const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
      for (const note of track.notes) {
        if (note.startBeat > fromBeat && note.startBeat <= toBeat) {
          const when = this.anchorCtxTime + (note.startBeat - this.anchorBeat) * secPerBeat;
          const durSec = Math.max(0.08, note.durationBeats * secPerBeat);
          const midi = Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose)));
          scheduleInstrumentNote(this.ctx, this.masterGain, this.reverbNode, {
            instrument: track.instrument,
            midi,
            startTime: Math.max(now, when),
            durationSec: durSec,
            velocity: note.velocity,
            volume: track.volume,
            pan: this.notePanFor(this.project!, track, midi),
          });
        }
      }
    }

    // Metronome clicks
    if (this.metronomeEnabled) {
      const startClick = Math.max(this.lastMetronomeBeat + 1, Math.ceil(fromBeat));
      const endClick = Math.floor(toBeat);
      for (let b = startClick; b <= endClick; b++) {
        if (b >= totalBeats) break;
        const when = this.anchorCtxTime + (b - this.anchorBeat) * secPerBeat;
        this.triggerMetronomeClick(Math.max(now, when), b % this.project.timeSignature.numerator === 0);
        this.lastMetronomeBeat = b;
      }
    }

    this.scheduledUntilBeat = toBeat;
  }

  private triggerMetronomeClick(when: number, isDownbeat: boolean) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDownbeat ? 1320 : 880, when);
    g.gain.setValueAtTime(isDownbeat ? 0.24 : 0.14, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(when);
    osc.stop(when + 0.055);
  }

  /** 停止当前所有原声轨播放（暂停 / 停止 / 跳转 / 循环回到开头时调用） */
  private stopAudioClips() {
    for (const node of this.audioNodes) {
      try {
        node.stop();
      } catch {
        // 已经结束的节点忽略
      }
    }
    this.audioNodes = [];
  }

  /** 从某个拍位置重新排布全部原声轨（音频不做时间伸缩，只按拍对齐） */
  private scheduleAudioClips(fromBeat: number) {
    this.stopAudioClips();
    if (!this.ctx || !this.project || !this.masterGain) return;
    const ctx = this.ctx;
    const hasSolo = this.project.tracks.some((t) => t.solo);

    for (const track of this.project.tracks) {
      if (!track.audio) continue;
      if (track.muted || (hasSolo && !track.solo)) continue;
      const buffer = getAudioClipBuffer(track.audio.id);
      if (!buffer) continue;
      const win = clipPlaybackWindow(track.audio, fromBeat, this.project.bpm);
      if (!win) continue;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const gain = ctx.createGain();
      gain.gain.value = Math.max(0, track.volume) * Math.max(0, track.audio.gain ?? 1) * this.masterVolume;

      let tail: AudioNode = gain;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, track.pan));
        gain.connect(panner);
        tail = panner;
      }
      source.connect(gain);
      // 原声轨直连主压缩器，绕过合成器音色匹配母带链，避免对原曲二次 EQ 与响度抽吸
      tail.connect(this.compressor ?? this.masterGain);

      const when = Math.max(ctx.currentTime, this.anchorCtxTime + win.whenOffsetSec);
      try {
        source.start(when, win.offsetSec, win.durationSec);
      } catch {
        continue;
      }
      source.onended = () => {
        this.audioNodes = this.audioNodes.filter((n) => n !== source);
      };
      this.audioNodes.push(source);
    }
  }

  /**
   * One-shot audition note (e.g. clicking Piano Roll keys, Jianpu notes, or previewing an instrument).
   */
  public previewNote(instrument: InstrumentId, midi: number, durationSec = 0.55, velocity = 0.82) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    scheduleInstrumentNote(ctx, this.masterGain, this.reverbNode, {
      instrument,
      midi,
      startTime: ctx.currentTime,
      durationSec,
      velocity,
      volume: 0.88,
      pan: 0,
    });
  }

  /**
   * Play a musical audition phrase tailored to any instrument's natural register & style.
   */
  public previewInstrumentDemo(instrument: InstrumentId) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const inst = INSTRUMENT_MAP[instrument];
    const now = ctx.currentTime;
    if (inst?.isPercussion) {
      const pattern =
        instrument === 'drum_808' || instrument === 'drum_edm_909' || instrument === 'drum_lofi_vinyl'
          ? [
              [36, 0],
              [42, 0.13],
              [39, 0.26],
              [instrument === 'drum_808' ? 56 : 42, 0.39],
              [36, 0.52],
              [46, 0.64],
            ]
          : instrument === 'latin_percussion'
            ? [
                [36, 0],
                [42, 0.11],
                [38, 0.22],
                [46, 0.33],
                [48, 0.44],
                [49, 0.56],
              ]
            : instrument === 'drum_orchestral_taiko' ||
                instrument === 'chinese_war_drums' ||
                instrument === 'drum_industrial_war'
              ? [
                  [36, 0],
                  [45, 0.15],
                  [38, 0.3],
                  [48, 0.45],
                  [36, 0.6],
                  [49, 0.76],
                ]
              : [
                  [36, 0],
                  [42, 0.14],
                  [38, 0.28],
                  [42, 0.42],
                  [instrument === 'drum_jazz_brush' ? 51 : 49, 0.56],
                ];
      pattern.forEach(([m, dt]) => {
        scheduleInstrumentNote(ctx, this.masterGain!, this.reverbNode, {
          instrument,
          midi: m,
          startTime: now + dt,
          durationSec: 0.35,
          velocity: 0.85,
          volume: 0.85,
        });
      });
      return;
    }

    // Lush sustained pads / choir / string ensemble / organs / brass section sound best with a rich chord bloom
    if (
      instrument === 'string_ensemble' ||
      instrument === 'chamber_strings' ||
      instrument === 'soft_string_pad' ||
      instrument === 'analog_string_machine' ||
      instrument === 'choir_pad' ||
      instrument === 'choir_aah' ||
      instrument === 'epic_choir' ||
      instrument === 'vocal_oh_pad' ||
      instrument === 'synth_pad' ||
      instrument === 'synth_warm_pad' ||
      instrument === 'glass_pad' ||
      instrument === 'future_bass_chord' ||
      instrument === 'dark_pad' ||
      instrument === 'ambient_drone' ||
      instrument === 'pipe_organ' ||
      instrument === 'brass_section' ||
      instrument === 'synth_brass'
    ) {
      const chord =
        instrument === 'choir_pad' || instrument === 'glass_pad' || instrument === 'choir_aah'
          ? [60, 64, 67, 72]
          : [48, 55, 60, 64, 67];
      chord.forEach((m, idx) => {
        scheduleInstrumentNote(ctx, this.masterGain!, this.reverbNode, {
          instrument,
          midi: m,
          startTime: now + idx * 0.035,
          durationSec: 0.95,
          velocity: 0.72,
          volume: 0.78,
        });
      });
      return;
    }

    let demoNotes: number[];
    let step = 0.11;
    let noteDur = 0.55;

    if (
      instrument === 'electric_bass' ||
      instrument === 'pick_bass' ||
      instrument === 'fretless_bass' ||
      instrument === 'slap_bass' ||
      instrument === 'upright_bass' ||
      instrument === 'contrabass' ||
      instrument === 'synth_sub_bass' ||
      instrument === 'bass_808_glide' ||
      instrument === 'synth_moog_bass' ||
      instrument === 'synth_reese_bass' ||
      instrument === 'synth_acid_bass' ||
      instrument === 'hybrid_epic_bass' ||
      instrument === 'tactical_pulse_synth' ||
      instrument === 'cinematic_braam' ||
      instrument === 'war_horn' ||
      instrument === 'sub_drone' ||
      instrument === 'tuba'
    ) {
      demoNotes =
        instrument === 'cinematic_braam' || instrument === 'war_horn'
          ? [38, 45, 38]
          : [36, 43, 46, 48];
      step = instrument === 'cinematic_braam' || instrument === 'war_horn' ? 0.45 : 0.14;
      noteDur = instrument === 'cinematic_braam' || instrument === 'war_horn' ? 0.9 : 0.34;
    } else if (instrument === 'timpani') {
      demoNotes = [43, 43, 48, 55];
      step = 0.18;
      noteDur = 0.65;
    } else if (
      instrument === 'cello' ||
      instrument === 'electric_cello' ||
      instrument === 'matouqin' ||
      instrument === 'french_horn' ||
      instrument === 'trombone' ||
      instrument === 'bassoon' ||
      instrument === 'english_horn' ||
      instrument === 'duduk' ||
      instrument === 'bass_flute' ||
      instrument === 'zhongruan' ||
      instrument === 'oud' ||
      instrument === 'lead_vocal_tenor' ||
      instrument === 'pop_male_vocal'
    ) {
      demoNotes = [48, 55, 57, 60];
      step = 0.15;
      noteDur = 0.65;
    } else if (instrument === 'handpan') {
      demoNotes = [50, 57, 60, 62, 65, 69];
      step = 0.12;
      noteDur = 0.95;
    } else if (
      instrument === 'guzheng' ||
      instrument === 'guqin' ||
      instrument === 'koto' ||
      instrument === 'shamisen' ||
      instrument === 'dizi' ||
      instrument === 'xiao' ||
      instrument === 'shakuhachi' ||
      instrument === 'hulusi' ||
      instrument === 'bawu' ||
      instrument === 'pipa' ||
      instrument === 'yangqin' ||
      instrument === 'erhu' ||
      instrument === 'jinghu' ||
      instrument === 'kamancheh' ||
      instrument === 'suona' ||
      instrument === 'mizmar' ||
      instrument === 'sheng' ||
      instrument === 'bianzhong'
    ) {
      demoNotes = instrument === 'guqin' ? [50, 55, 57, 62] : [62, 66, 69, 74];
      step = instrument === 'guqin' ? 0.18 : 0.11;
    } else if (
      instrument === 'ukulele' ||
      instrument === 'kalimba' ||
      instrument === 'kalimba_soft' ||
      instrument === 'music_box' ||
      instrument === 'celesta' ||
      instrument === 'glockenspiel' ||
      instrument === 'piccolo' ||
      instrument === 'irish_whistle' ||
      instrument === 'wind_chimes' ||
      instrument === 'xylophone' ||
      instrument === 'mandolin' ||
      instrument === 'steel_drums'
    ) {
      demoNotes = instrument === 'piccolo' || instrument === 'glockenspiel' ? [72, 76, 79, 84] : [67, 72, 76, 79];
      step = 0.1;
    } else if (instrument === 'chiptune_lead' || instrument === 'chiptune_square') {
      demoNotes = [60, 64, 67, 72, 76, 72];
      step = 0.08;
      noteDur = 0.18;
    } else if (instrument === 'phonk_cowbell') {
      demoNotes = [60, 63, 67, 65, 63];
      step = 0.13;
      noteDur = 0.24;
    } else if (instrument === 'muted_guitar' || instrument === 'staccato_strings') {
      demoNotes = [55, 55, 60, 64, 67];
      step = 0.11;
      noteDur = 0.22;
    } else {
      demoNotes = [60, 64, 67, 72];
    }

    demoNotes.forEach((m, idx) => {
      scheduleInstrumentNote(ctx, this.masterGain!, this.reverbNode, {
        instrument,
        midi: m,
        startTime: now + idx * step,
        durationSec: noteDur,
        velocity: 0.82,
        volume: 0.84,
      });
    });
  }

  /**
   * One-shot audition of a transcribed ScoreProject (optionally synced with the original AudioBuffer)
   * right inside the AudioTranscriberModal for instant A/B accuracy comparison!
   */
  public previewTranscribedProject(
    project: ScoreProject,
    options: {
      originalBuffer?: AudioBuffer | null;
      trimStartSec?: number;
      playOriginal?: boolean;
      playScore?: boolean;
      maxSeconds?: number;
      onProgress?: (state: { currentBeat: number; currentSec: number; totalSec: number }) => void;
      onEnded?: () => void;
    } = {}
  ) {
    this.stopPreviewProject();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    const {
      originalBuffer = null,
      trimStartSec = 0,
      playOriginal = false,
      playScore = true,
      maxSeconds = 18,
      onProgress,
      onEnded,
    } = options;

    const now = ctx.currentTime + 0.04;
    const secPerBeat = 60 / Math.max(40, project.bpm || 110);
    let maxEndSec = 0;

    // 试听时临时挂上该工程的音色匹配母带链，让 A/B 听感一致
    if (project.mastering) {
      this.previewMasteringOverride = project;
      this.rebuildMixGraph();
      if (this.mastering) {
        scheduleLoudnessAutomation(this.mastering.dynamicsGain.gain, project.mastering, {
          startTime: now,
          startBeat: 0,
          secPerBeat,
          totalBeats: getScoreTotalBeats(project.tracks, project.timeSignature.numerator),
        });
      }
    }

    if (playOriginal && originalBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = originalBuffer;
      const g = ctx.createGain();
      g.gain.value = (playScore ? 0.45 : 0.9) * this.masterVolume;
      src.connect(g);
      // 试听原声时绕过合成器校准母带链，保持原音频真实听感用于 A/B 对比
      g.connect(this.compressor ?? this.masterGain);
      const safeTrim = Math.max(0, Math.min(originalBuffer.duration - 0.05, trimStartSec));
      const playDur = Math.min(maxSeconds, Math.max(0.1, originalBuffer.duration - safeTrim));
      src.start(now, safeTrim, playDur);
      this.previewAudioNode = src;
      maxEndSec = Math.max(maxEndSec, playDur);
    }

    if (playScore) {
      for (const track of project.tracks) {
        if (track.muted) continue;
        const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
        for (const note of track.notes) {
          const offsetSec = note.startBeat * secPerBeat;
          if (offsetSec >= maxSeconds) continue;
          const durSec = Math.min(maxSeconds - offsetSec, Math.max(0.08, note.durationBeats * secPerBeat));
          const midi = Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose)));
          const handle = scheduleInstrumentNote(ctx, this.masterGain, this.reverbNode, {
            instrument: track.instrument,
            midi,
            startTime: now + offsetSec,
            durationSec: durSec,
            velocity: note.velocity,
            volume: track.volume * (playOriginal ? 0.85 : 0.95),
            pan: this.notePanFor(project, track, midi),
          });
          this.previewHandles.push(handle);
          maxEndSec = Math.max(maxEndSec, offsetSec + durSec);
        }
      }
    }

    const totalMs = Math.max(400, Math.ceil((maxEndSec + 0.35) * 1000));
    const totalSec = Math.max(0.4, maxEndSec);

    if (onProgress) {
      const tick = () => {
        if (!this.ctx || this.previewStopTimer === null) return;
        const elapsed = Math.max(0, this.ctx.currentTime - now);
        const currentBeat = elapsed / secPerBeat;
        onProgress({
          currentBeat,
          currentSec: Math.min(totalSec, elapsed),
          totalSec,
        });
        this.previewRafId = window.requestAnimationFrame(tick);
      };
      this.previewRafId = window.requestAnimationFrame(tick);
    }

    this.previewStopTimer = window.setTimeout(() => {
      this.stopPreviewProject();
      onEnded?.();
    }, totalMs);
  }

  public stopPreviewProject() {
    if (this.previewRafId !== null) {
      window.cancelAnimationFrame(this.previewRafId);
      this.previewRafId = null;
    }
    if (this.previewStopTimer !== null) {
      clearTimeout(this.previewStopTimer);
      this.previewStopTimer = null;
    }
    if (this.previewAudioNode) {
      try {
        this.previewAudioNode.stop();
      } catch {
        // ignore
      }
      this.previewAudioNode = null;
    }
    this.previewHandles.forEach((h) => h.stop());
    this.previewHandles = [];
    if (this.previewMasteringOverride) {
      this.previewMasteringOverride = null;
      this.rebuildMixGraph();
    }
  }

  /**
   * Live sustained note on/off for interactive keyboard playing.
   */
  public noteOn(keyId: string, instrument: InstrumentId, midi: number, velocity = 0.84) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    this.noteOff(keyId);
    const handle = scheduleInstrumentNote(ctx, this.masterGain, this.reverbNode, {
      instrument,
      midi,
      startTime: ctx.currentTime,
      durationSec: 3.5,
      velocity,
      volume: 0.9,
      pan: 0,
    });
    this.liveNotes.set(keyId, handle);
  }

  public noteOff(keyId: string) {
    const handle = this.liveNotes.get(keyId);
    if (handle) {
      handle.stop();
      this.liveNotes.delete(keyId);
    }
  }

  public releaseAllLiveNotes() {
    this.liveNotes.forEach((h) => h.stop());
    this.liveNotes.clear();
  }

  /**
   * Decode any user-uploaded audio file (MP3, WAV, OGG, M4A, FLAC) into an AudioBuffer.
   */
  public async decodeAudioFile(arrayBuffer: ArrayBuffer): Promise<AudioBuffer> {
    const ctx = this.ensureContext();
    return ctx.decodeAudioData(arrayBuffer.slice(0));
  }

  /**
   * Offline high-quality WAV export rendering all active tracks with full synthesis + hall reverb!
   */
  public async renderProjectToWav(project: ScoreProject): Promise<Blob> {
    const sampleRate = 44100;
    const secPerBeat = 60 / project.bpm;
    const totalBeats = getScoreTotalBeats(project.tracks, project.timeSignature.numerator);
    const totalSec = Math.min(240, totalBeats * secPerBeat + 3.0);
    const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

    const master = offline.createGain();
    master.gain.value = 0.85;
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 14;
    comp.ratio.value = 2;
    comp.attack.value = 0.008;
    comp.release.value = 0.24;

    const reverb = offline.createConvolver();
    reverb.buffer = createConcertHallImpulse(offline, 2.3, 2.35);
    const reverbRet = offline.createGain();
    reverbRet.gain.value = 0.48;
    reverb.connect(reverbRet);

    // 有母带参数时串入音色匹配链（多段 EQ + 软限幅 + M/S 展宽）
    let chain: MasteringChain | null = null;
    if (project.mastering) {
      chain = createMasteringChain(offline, project.mastering);
      master.connect(chain.input);
      reverbRet.connect(chain.input);
      chain.output.connect(comp);
      scheduleLoudnessAutomation(chain.dynamicsGain.gain, project.mastering, {
        startTime: 0.08,
        startBeat: 0,
        secPerBeat,
        totalBeats,
        stepSec: 0.1,
      });
    } else {
      master.connect(comp);
      reverbRet.connect(comp);
    }
    comp.connect(offline.destination);

    const hasSolo = project.tracks.some((t) => t.solo);
    for (const track of project.tracks) {
      if (track.muted || (hasSolo && !track.solo)) continue;
      const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
      for (const note of track.notes) {
        const midi = Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose)));
        scheduleInstrumentNote(offline, master, reverb, {
          instrument: track.instrument,
          midi,
          startTime: 0.08 + note.startBeat * secPerBeat,
          durationSec: Math.max(0.08, note.durationBeats * secPerBeat),
          velocity: note.velocity,
          volume: track.volume,
          pan: this.notePanFor(project, track, midi),
        });
      }
    }

    for (const track of project.tracks) {
      if (!track.audio) continue;
      if (track.muted || (hasSolo && !track.solo)) continue;
      const buffer = getAudioClipBuffer(track.audio.id);
      if (!buffer) continue;
      const source = offline.createBufferSource();
      source.buffer = buffer;
      const clipGain = offline.createGain();
      clipGain.gain.value = Math.max(0, track.volume) * Math.max(0, track.audio.gain ?? 1);
      source.connect(clipGain);
      clipGain.connect(master);
      const trim = Math.max(0, Math.min(buffer.duration, track.audio.trimStartSec ?? 0));
      source.start(0.08 + Math.max(0, track.audio.startBeat) * secPerBeat, trim);
    }

    const rendered = await offline.startRendering();
    // 导出时按原曲响度做一次精确归一化（实时播放走 AGC，这里走离线归一化）
    const target = project.toneProfile;
    if (target) {
      const chans: Float32Array[] = [];
      for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
        chans.push(rendered.getChannelData(ch));
      }
      let sumSq = 0;
      let peak = 0;
      let n = 0;
      for (const data of chans) {
        for (let i = 0; i < data.length; i++) {
          sumSq += data[i] * data[i];
          const a = Math.abs(data[i]);
          if (a > peak) peak = a;
        }
        n += data.length;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, n));
      if (rms > 1e-5 && peak > 1e-5) {
        const targetRms = Math.pow(10, target.rmsDb / 20);
        const ceiling = Math.pow(10, -1 / 20);
        const loudnessGain = targetRms / rms;
        const peakGain = ceiling / peak;
        const gain = Math.min(loudnessGain, peakGain);
        if (Math.abs(gain - 1) > 0.01) {
          for (const data of chans) {
            for (let i = 0; i < data.length; i++) data[i] *= gain;
          }
        }
      }
    }
    return encodeAudioBufferToWav(rendered);
  }
}

export const audioEngine = new SonoraAudioEngine();

import { INSTRUMENT_MAP } from '../data/instruments';
import { InstrumentId, ScoreProject } from '../types/music';
import { getScoreTotalBeats } from '../utils/musicTheory';
import { encodeAudioBufferToWav } from '../utils/wavEncoder';
import { clipPlaybackWindow, getAudioClipBuffer, projectEndBeat } from './audioClip';
import { LiveNoteHandle, scheduleInstrumentNote } from './instrumentSynth';

function createConcertHallImpulse(ctx: BaseAudioContext, durationSec = 2.0, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      const white = Math.random() * 2 - 1;
      // Warm concert hall high-frequency damping
      lp = lp * 0.55 + white * 0.45;
      data[i] = lp * env * 0.55;
    }
  }
  return impulse;
}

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

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.16;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = createConcertHallImpulse(this.ctx, 1.9, 2.8);

      this.reverbReturn = this.ctx.createGain();
      this.reverbReturn.gain.value = 0.42;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.78;

      this.reverbNode.connect(this.reverbReturn);
      this.reverbReturn.connect(this.compressor);
      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public setProject(project: ScoreProject) {
    const oldBpm = this.project?.bpm;
    this.project = project;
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
    this.emit();
  }

  public pause() {
    if (!this.isPlaying) return;
    this.updateClock();
    this.isPlaying = false;
    this.stopLoops();
    this.emit();
  }

  public stop() {
    this.isPlaying = false;
    this.currentBeat = 0;
    this.anchorBeat = 0;
    this.stopLoops();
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
      } else {
        this.currentBeat = 0;
        this.isPlaying = false;
        this.stopLoops();
      }
    } else {
      this.currentBeat = nextBeat;
    }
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
          scheduleInstrumentNote(this.ctx, this.masterGain, this.reverbNode, {
            instrument: track.instrument,
            midi: Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose))),
            startTime: Math.max(now, when),
            durationSec: durSec,
            velocity: note.velocity,
            volume: track.volume,
            pan: track.pan,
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
      gain.gain.value = Math.max(0, track.volume) * Math.max(0, track.audio.gain ?? 1);

      let tail: AudioNode = gain;
      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = Math.max(-1, Math.min(1, track.pan));
        gain.connect(panner);
        tail = panner;
      }
      source.connect(gain);
      tail.connect(this.masterGain);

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
   * Play a musical audition phrase tailored to any of the 53 instruments' natural register & style.
   */
  public previewInstrumentDemo(instrument: InstrumentId) {
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    const inst = INSTRUMENT_MAP[instrument];
    const now = ctx.currentTime;
    if (inst?.isPercussion) {
      const pattern =
        instrument === 'drum_808'
          ? [
              [36, 0],
              [42, 0.13],
              [39, 0.26],
              [56, 0.39],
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
            : [
                [36, 0],
                [42, 0.14],
                [38, 0.28],
                [42, 0.42],
                [49, 0.56],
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
      instrument === 'choir_pad' ||
      instrument === 'synth_pad' ||
      instrument === 'synth_warm_pad' ||
      instrument === 'glass_pad' ||
      instrument === 'pipe_organ' ||
      instrument === 'brass_section' ||
      instrument === 'synth_brass'
    ) {
      const chord = instrument === 'choir_pad' || instrument === 'glass_pad' ? [60, 64, 67, 72] : [48, 55, 60, 64, 67];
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
      instrument === 'slap_bass' ||
      instrument === 'upright_bass' ||
      instrument === 'synth_sub_bass' ||
      instrument === 'synth_reese_bass' ||
      instrument === 'synth_acid_bass' ||
      instrument === 'tuba'
    ) {
      demoNotes = [36, 43, 46, 48];
      step = 0.14;
      noteDur = 0.34;
    } else if (instrument === 'timpani') {
      demoNotes = [43, 43, 48, 55];
      step = 0.18;
      noteDur = 0.65;
    } else if (
      instrument === 'cello' ||
      instrument === 'matouqin' ||
      instrument === 'french_horn' ||
      instrument === 'trombone' ||
      instrument === 'bassoon' ||
      instrument === 'zhongruan' ||
      instrument === 'lead_vocal_tenor'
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
      instrument === 'dizi' ||
      instrument === 'xiao' ||
      instrument === 'shakuhachi' ||
      instrument === 'hulusi' ||
      instrument === 'bawu' ||
      instrument === 'pipa' ||
      instrument === 'yangqin' ||
      instrument === 'erhu' ||
      instrument === 'suona' ||
      instrument === 'sheng' ||
      instrument === 'bianzhong'
    ) {
      demoNotes = instrument === 'guqin' ? [50, 55, 57, 62] : [62, 66, 69, 74];
      step = instrument === 'guqin' ? 0.18 : 0.11;
    } else if (
      instrument === 'ukulele' ||
      instrument === 'kalimba' ||
      instrument === 'music_box' ||
      instrument === 'celesta' ||
      instrument === 'xylophone' ||
      instrument === 'mandolin' ||
      instrument === 'steel_drums'
    ) {
      demoNotes = [67, 72, 76, 79];
      step = 0.1;
    } else if (instrument === 'chiptune_lead') {
      demoNotes = [60, 64, 67, 72, 76, 72];
      step = 0.08;
      noteDur = 0.18;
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
      onEnded,
    } = options;

    const now = ctx.currentTime + 0.04;
    const secPerBeat = 60 / Math.max(40, project.bpm || 110);
    let maxEndSec = 0;

    if (playOriginal && originalBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = originalBuffer;
      const g = ctx.createGain();
      g.gain.value = playScore ? 0.45 : 0.9;
      src.connect(g);
      g.connect(this.masterGain);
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
          const handle = scheduleInstrumentNote(ctx, this.masterGain, this.reverbNode, {
            instrument: track.instrument,
            midi: Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose))),
            startTime: now + offsetSec,
            durationSec: durSec,
            velocity: note.velocity,
            volume: track.volume * (playOriginal ? 0.85 : 0.95),
            pan: track.pan,
          });
          this.previewHandles.push(handle);
          maxEndSec = Math.max(maxEndSec, offsetSec + durSec);
        }
      }
    }

    const totalMs = Math.max(400, Math.ceil((maxEndSec + 0.35) * 1000));
    this.previewStopTimer = window.setTimeout(() => {
      this.stopPreviewProject();
      onEnded?.();
    }, totalMs);
  }

  public stopPreviewProject() {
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
    const totalSec = Math.min(180, totalBeats * secPerBeat + 2.4);
    const offline = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

    const master = offline.createGain();
    master.gain.value = 0.85;
    const comp = offline.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;

    const reverb = offline.createConvolver();
    reverb.buffer = createConcertHallImpulse(offline, 1.8, 2.8);
    const reverbRet = offline.createGain();
    reverbRet.gain.value = 0.4;

    master.connect(comp);
    reverb.connect(reverbRet);
    reverbRet.connect(comp);
    comp.connect(offline.destination);

    const hasSolo = project.tracks.some((t) => t.solo);
    for (const track of project.tracks) {
      if (track.muted || (hasSolo && !track.solo)) continue;
      const isDrum = INSTRUMENT_MAP[track.instrument]?.isPercussion;
      for (const note of track.notes) {
        scheduleInstrumentNote(offline, master, reverb, {
          instrument: track.instrument,
          midi: Math.max(12, Math.min(108, note.midi + (isDrum ? 0 : track.transpose))),
          startTime: 0.08 + note.startBeat * secPerBeat,
          durationSec: Math.max(0.08, note.durationBeats * secPerBeat),
          velocity: note.velocity,
          volume: track.volume,
          pan: track.pan,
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
    return encodeAudioBufferToWav(rendered);
  }
}

export const audioEngine = new SonoraAudioEngine();

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Brain,
  CheckCircle2,
  Cpu,
  FileAudio,
  Headphones,
  Loader2,
  Mic,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { LiveInstrumentStage, MiniMeterBars } from './LiveInstrumentStage';
import { CATEGORY_META, INSTRUMENT_MAP, INSTRUMENTS } from '../data/instruments';
import { PRESET_SCORES } from '../data/presets';
import {
  DEFAULT_TRANSCRIPTION_OPTIONS,
  TranscriptionProgress,
} from '../transcription/audioTranscriber';
import type { NeuralInferenceCache } from '../transcription/neuralTranscriber';
import { runAudioTranscriptionWithCache } from '../transcription/runTranscription';
import {
  InstrumentCategory,
  InstrumentId,
  ScoreProject,
  TranscriptionEngine,
  TranscriptionMode,
  TranscriptionOptions,
  TranscriptionPitchRange,
  TranscriptionResult,
} from '../types/music';
import { parseMidiFile } from '../utils/midiCodec';
import { summarizeLiveInstruments } from '../utils/liveInstruments';
import { getKeyInfo } from '../utils/musicTheory';

export interface ImportedAudioPayload {
  buffer: AudioBuffer;
  name: string;
  trimStartSec?: number;
}

interface AudioTranscriberModalProps {
  open: boolean;
  onClose: () => void;
  onImportProject: (project: ScoreProject, audio?: ImportedAudioPayload) => void;
}

type PreviewMode = 'none' | 'original' | 'score' | 'both';

export const AudioTranscriberModal: React.FC<AudioTranscriberModalProps> = ({
  open,
  onClose,
  onImportProject,
}) => {
  const [options, setOptions] = useState<TranscriptionOptions>({ ...DEFAULT_TRANSCRIPTION_OPTIONS });
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [fileName, setFileName] = useState<string>('');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<TranscriptionProgress | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('none');
  const [previewProgress, setPreviewProgress] = useState<{
    currentBeat: number;
    currentSec: number;
    totalSec: number;
  } | null>(null);

  const neuralCacheRef = useRef<NeuralInferenceCache | null>(null);

  // Microphone recording state
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micChunksRef = useRef<Blob[]>([]);
  const micTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stopAnyPreview = () => {
    audioEngine.stopPreviewProject();
    setPreviewMode('none');
    setPreviewProgress(null);
  };

  useEffect(() => {
    if (!open) {
      stopAnyPreview();
    }
  }, [open]);

  // Draw Spectrogram + Detected Note Piano-Roll Overlay + Waveform
  useEffect(() => {
    const canvas = specCanvasRef.current;
    if (!canvas || !result) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);

    const spec = result.meta.spectrogramPreview;
    if (spec.length > 0 && spec[0].length > 0) {
      const cols = spec.length;
      const rows = spec[0].length;
      const cellW = w / cols;
      const cellH = h / rows;

      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const v = spec[c][r];
          if (v < 0.08) continue;
          ctx.fillStyle = `rgba(15, 15, 18, ${Math.min(0.62, v * 0.78)})`;
          ctx.fillRect(c * cellW, h - (r + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
        }
      }
    }

    // Overlay detected pitched notes directly onto the spectrogram (MIDI 33..93)
    const totalSec = Math.max(0.5, result.meta.durationSeconds);
    const secPerBeat = 60 / Math.max(40, result.project.bpm || 110);
    const originSec = result.meta.audioTrimStartSec ?? 0;

    for (const tr of result.project.tracks) {
      if (tr.muted || INSTRUMENT_MAP[tr.instrument]?.isPercussion) continue;
      for (const n of tr.notes) {
        const startSec = originSec + n.startBeat * secPerBeat;
        const durSec = Math.max(0.06, n.durationBeats * secPerBeat);
        const x = (startSec / totalSec) * w;
        const noteW = Math.max(2.5, (durSec / totalSec) * w);
        const normPitch = Math.max(0, Math.min(1, (n.midi - 33) / 60));
        const y = h - normPitch * (h * 0.86) - h * 0.12;
        ctx.fillStyle = 'rgba(118, 251, 145, 0.92)';
        ctx.fillRect(x, y - 2, noteW, 4);
        ctx.strokeStyle = 'rgba(10, 10, 10, 0.55)';
        ctx.lineWidth = 0.6;
        ctx.strokeRect(x, y - 2, noteW, 4);
      }
    }

    // Crisp 1px monochrome waveform trace at bottom
    const peaks = result.meta.waveformPeaks;
    if (peaks.length > 0) {
      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      const midY = h * 0.91;
      for (let i = 0; i < peaks.length; i++) {
        const x = (i / (peaks.length - 1)) * w;
        const amp = peaks[i] * (h * 0.12);
        if (i === 0) ctx.moveTo(x, midY - amp);
        else ctx.lineTo(x, midY - amp);
      }
      ctx.stroke();
    }
  }, [result]);

  const isScorePreviewing = previewMode === 'score' || previewMode === 'both';

  const previewLiveSummary = useMemo(() => {
    if (!result) return null;
    const base = summarizeLiveInstruments(
      result.project,
      previewProgress?.currentBeat ?? 0,
      isScorePreviewing,
      { includeAudioClips: false }
    );
    if (previewMode === 'original') {
      return {
        ...base,
        headline: fileName || '原始导入音频',
        subline: '正在播放原音频参考（未叠加合成乐器）',
      };
    }
    return base;
  }, [result, previewProgress?.currentBeat, isScorePreviewing, previewMode, fileName]);

  const previewLiveMap = useMemo(
    () => new Map((previewLiveSummary?.tracks ?? []).map((s) => [s.trackId, s])),
    [previewLiveSummary]
  );

  if (!open) return null;

  const analyzeBuffer = async (
    buf: AudioBuffer,
    name: string,
    opts: TranscriptionOptions,
    reuseCache = true
  ) => {
    stopAnyPreview();
    setIsAnalyzing(true);
    setError(null);
    setProgress({
      stage: 'init',
      progress: 4,
      detail:
        opts.engine === 'neural'
          ? '正在启动 Basic Pitch AI 神经扒谱引擎...'
          : '正在启动多分辨率 DSP 增强扒谱引擎...',
    });
    try {
      const out = await runAudioTranscriptionWithCache(
        buf,
        name,
        opts,
        (p) => setProgress(p),
        reuseCache ? neuralCacheRef.current : null
      );
      if (out.neuralCache) {
        neuralCacheRef.current = out.neuralCache;
      }
      setResult(out.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '音频识别失败，请更换音频文件重试');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    stopAnyPreview();
    neuralCacheRef.current = null;

    // Direct Standard MIDI import
    if (/\.(mid|midi)$/i.test(file.name)) {
      try {
        const arr = await file.arrayBuffer();
        const project = parseMidiFile(arr, file.name);
        onImportProject(project);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'MIDI 文件解析失败');
      }
      return;
    }

    try {
      setFileName(file.name);
      setIsAnalyzing(true);
      setResult(null);
      setProgress({ stage: 'decode', progress: 5, detail: `正在解码音频文件 ${file.name}...` });
      const arr = await file.arrayBuffer();
      const decoded = await audioEngine.decodeAudioFile(arr);
      setAudioBuffer(decoded);
      const nextOpts: TranscriptionOptions = { ...options, bpmOverride: undefined };
      setOptions(nextOpts);
      await analyzeBuffer(decoded, file.name, nextOpts, false);
    } catch (err) {
      setIsAnalyzing(false);
      setError(
        err instanceof Error
          ? `无法解码该音频文件：${err.message}`
          : '无法解码该音频格式，请尝试 MP3 / WAV / OGG / M4A / MIDI 文件'
      );
    }
  };

  const handleGenerateDemoAudio = async () => {
    setError(null);
    stopAnyPreview();
    neuralCacheRef.current = null;
    setIsAnalyzing(true);
    setResult(null);
    setFileName('演示音频_小星星合奏.wav');
    setProgress({ stage: 'demo', progress: 4, detail: '正在渲染一段真实 WAV 测试音频用于扒谱演示...' });
    try {
      const demoProject = PRESET_SCORES[PRESET_SCORES.length - 1];
      const wavBlob = await audioEngine.renderProjectToWav(demoProject);
      const arr = await wavBlob.arrayBuffer();
      const decoded = await audioEngine.decodeAudioFile(arr);
      setAudioBuffer(decoded);
      const nextOpts: TranscriptionOptions = { ...options, bpmOverride: undefined };
      setOptions(nextOpts);
      await analyzeBuffer(decoded, '演示音频_小星星合奏.wav', nextOpts, false);
    } catch (err) {
      setIsAnalyzing(false);
      setError(err instanceof Error ? err.message : '生成测试音频失败');
    }
  };

  const toggleMicRecording = async () => {
    if (isMicRecording) {
      mediaRecorderRef.current?.stop();
      setIsMicRecording(false);
      if (micTimerRef.current !== null) {
        clearInterval(micTimerRef.current);
        micTimerRef.current = null;
      }
      return;
    }

    setError(null);
    stopAnyPreview();
    neuralCacheRef.current = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      micChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) micChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(micChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        try {
          setFileName('麦克风录音扒谱.webm');
          setIsAnalyzing(true);
          setResult(null);
          setProgress({ stage: 'decode', progress: 5, detail: '正在解码麦克风录音...' });
          const arr = await blob.arrayBuffer();
          const decoded = await audioEngine.decodeAudioFile(arr);
          setAudioBuffer(decoded);
          const micOpts: TranscriptionOptions = {
            ...options,
            mode: 'melody',
            pitchRange: 'vocal',
            bpmOverride: undefined,
          };
          setOptions(micOpts);
          await analyzeBuffer(decoded, '麦克风录音扒谱.webm', micOpts, false);
        } catch (err) {
          setIsAnalyzing(false);
          setError(err instanceof Error ? err.message : '录音解码失败');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsMicRecording(true);
      setMicSeconds(0);
      micTimerRef.current = window.setInterval(() => setMicSeconds((s) => s + 1), 1000);
    } catch {
      setError('无法访问麦克风，请检查浏览器录音权限或直接上传本地音频文件');
    }
  };

  const togglePreview = (mode: Exclude<PreviewMode, 'none'>) => {
    if (previewMode === mode) {
      stopAnyPreview();
      return;
    }
    if (!result) return;
    setPreviewMode(mode);
    setPreviewProgress({ currentBeat: 0, currentSec: 0, totalSec: 22 });
    audioEngine.previewTranscribedProject(result.project, {
      originalBuffer: audioBuffer,
      trimStartSec: result.meta.audioTrimStartSec ?? 0,
      playOriginal: mode === 'original' || mode === 'both',
      playScore: mode === 'score' || mode === 'both',
      maxSeconds: 22,
      onProgress: (p) => setPreviewProgress(p),
      onEnded: () => {
        setPreviewMode('none');
        setPreviewProgress(null);
      },
    });
  };

  const handleChangeTrackInstrument = (trackId: string, nextInstrument: InstrumentId) => {
    setResult((prev) => {
      if (!prev) return prev;
      const updatedProject: ScoreProject = {
        ...prev.project,
        tracks: prev.project.tracks.map((t) =>
          t.id === trackId ? { ...t, instrument: nextInstrument } : t
        ),
      };
      if (previewMode !== 'none') {
        setPreviewProgress({ currentBeat: 0, currentSec: 0, totalSec: 22 });
        audioEngine.previewTranscribedProject(updatedProject, {
          originalBuffer: audioBuffer,
          trimStartSec: prev.meta.audioTrimStartSec ?? 0,
          playOriginal: previewMode === 'original' || previewMode === 'both',
          playScore: previewMode === 'score' || previewMode === 'both',
          maxSeconds: 22,
          onProgress: (p) => setPreviewProgress(p),
          onEnded: () => {
            setPreviewMode('none');
            setPreviewProgress(null);
          },
        });
      } else {
        audioEngine.previewInstrumentDemo(nextInstrument);
      }
      return {
        ...prev,
        project: updatedProject,
      };
    });
  };

  const handleToggleTrackMuted = (trackId: string) => {
    setResult((prev) => {
      if (!prev) return prev;
      const updatedProject: ScoreProject = {
        ...prev.project,
        tracks: prev.project.tracks.map((t) =>
          t.id === trackId ? { ...t, muted: !t.muted } : t
        ),
      };
      if (previewMode !== 'none') {
        setPreviewProgress({ currentBeat: 0, currentSec: 0, totalSec: 22 });
        audioEngine.previewTranscribedProject(updatedProject, {
          originalBuffer: audioBuffer,
          trimStartSec: prev.meta.audioTrimStartSec ?? 0,
          playOriginal: previewMode === 'original' || previewMode === 'both',
          playScore: previewMode === 'score' || previewMode === 'both',
          maxSeconds: 22,
          onProgress: (p) => setPreviewProgress(p),
          onEnded: () => {
            setPreviewMode('none');
            setPreviewProgress(null);
          },
        });
      }
      return {
        ...prev,
        project: updatedProject,
      };
    });
  };

  const hasNeuralCache = Boolean(
    neuralCacheRef.current && neuralCacheRef.current.fileName === fileName && options.engine === 'neural'
  );

  const activeBpm = options.bpmOverride ?? result?.meta.detectedBpm ?? 110;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[#e6e6e6] bg-white shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f0f0f0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="syn-brand-pill flex h-7 w-7 items-center justify-center rounded-full text-black">
              <AudioLines className="h-3.5 w-3.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-black">
                AI 音频扒谱工作台 / MIDI 导入
              </h3>
              <p className="text-[11px] text-[#8a8d93]">
                本地 Basic Pitch 神经网络 + 多分辨率 DSP 双引擎 · 零云端上传
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="syn-squircle flex h-8 w-8 items-center justify-center"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#f6f7f7] p-5">
          {/* Engine Selector Banner */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(
              [
                {
                  id: 'neural' as TranscriptionEngine,
                  title: 'AI 神经网络扒谱 · Basic Pitch（推荐）',
                  desc: '本地 916 KB CNN 深度学习模型，复杂流行/钢琴/吉他/人声多音识别大幅跃升',
                  icon: Brain,
                },
                {
                  id: 'dsp' as TranscriptionEngine,
                  title: '多分辨率 DSP 增强引擎（极速）',
                  desc: '8192/2048 双分辨率频谱白化 + 自动音准校准 + 维特比旋律追踪，毫秒级响应',
                  icon: Cpu,
                },
              ] as const
            ).map((eng) => {
              const active = (options.engine ?? 'neural') === eng.id;
              const Icon = eng.icon;
              return (
                <button
                  key={eng.id}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, engine: eng.id }))}
                  className={`flex items-start gap-2.5 rounded-[16px] border p-3 text-left transition ${
                    active
                      ? 'border-[#76fb91] bg-[#effff2] shadow-2xs'
                      : 'border-[#eaeaea] bg-white hover:border-black/25'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] ${
                      active ? 'bg-black text-[#76fb91]' : 'bg-[#f2f2f2] text-[#52525b]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-black">{eng.title}</div>
                    <div className="mt-0.5 text-[10.5px] leading-relaxed text-[#6b6e74]">
                      {eng.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Upload Dropzone + Quick Actions */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFileSelected(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="md:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-[18px] border border-dashed border-[#cccccc] bg-white px-4 py-5 text-center transition hover:border-black hover:bg-[#f9fffa]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f2f2f2] text-black">
                <Upload className="h-4 w-4" />
              </span>
              <div className="mt-2 text-sm font-semibold text-black">
                拖入或点击选择音频 / MIDI 文件
              </div>
              <div className="mt-1 font-mono-num text-[11px] text-[#8a8d93]">
                MP3 · WAV · OGG · M4A · FLAC · MID
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.mid,.midi"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileSelected(f);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="flex flex-col justify-between gap-2.5">
              <button
                type="button"
                onClick={() => void toggleMicRecording()}
                disabled={isAnalyzing}
                className={`flex flex-1 flex-col items-center justify-center rounded-[16px] border px-3 py-2.5 text-center transition ${
                  isMicRecording
                    ? 'border-[#ef4444] bg-[#ef4444] text-white'
                    : 'border-[#eaeaea] bg-white text-black hover:border-black/25'
                }`}
              >
                {isMicRecording ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    <span className="mt-1.5 font-mono-num text-xs font-semibold">
                      停止录音 ({micSeconds}s)
                    </span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4 text-black" />
                    <span className="mt-1 text-xs font-semibold">麦克风实录扒谱</span>
                    <span className="mt-0.5 text-[10px] text-[#8a8d93]">哼唱或乐器即录即转</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleGenerateDemoAudio()}
                disabled={isAnalyzing || isMicRecording}
                className="syn-mint-hero flex h-10 items-center justify-center gap-1.5 px-3 text-xs font-semibold text-black transition hover:brightness-98"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>生成测试音频体验扒谱</span>
              </button>
            </div>
          </div>

          {/* Recognition Parameters */}
          <div className="rounded-[18px] border border-[#eaeaea] bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-black">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#52525b]" />
                <span>识别与分轨参数</span>
                {hasNeuralCache && (
                  <span className="rounded-full bg-[#e8ffed] px-2 py-0.5 text-[10px] font-medium text-[#15803d]">
                    神经特征已缓存 · 调参秒级重解
                  </span>
                )}
              </div>
              {audioBuffer && !isAnalyzing && (
                <button
                  type="button"
                  onClick={() => void analyzeBuffer(audioBuffer, fileName, options, true)}
                  className="syn-pill-black flex h-7 items-center gap-1 px-3 text-[11px]"
                >
                  <Sparkles className="h-3 w-3 text-[#76fb91]" />
                  <span>{hasNeuralCache ? '应用参数瞬时重解' : '重新识别'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#8a8d93]">分轨模式</span>
                <select
                  value={options.mode}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, mode: e.target.value as TranscriptionMode }))
                  }
                  className="syn-select px-2.5 py-1.5 text-xs"
                >
                  <option value="multitrack">智能多轨分离</option>
                  <option value="piano">全音域钢琴单轨</option>
                  <option value="melody">纯净主旋律</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#8a8d93]">音域聚焦</span>
                <select
                  value={options.pitchRange ?? 'full'}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      pitchRange: e.target.value as TranscriptionPitchRange,
                    }))
                  }
                  className="syn-select px-2.5 py-1.5 text-xs"
                >
                  <option value="full">全音域 (A0–C8)</option>
                  <option value="vocal">流行人声 (G2–D6)</option>
                  <option value="guitar">吉他中音 (E2–E6)</option>
                  <option value="bass">低音贝斯 (C1–C4)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-[#8a8d93]">量化网格</span>
                <select
                  value={options.quantizeGrid}
                  onChange={(e) =>
                    setOptions((o) => ({
                      ...o,
                      quantizeGrid: Number(e.target.value) as 0 | 0.25 | 0.5,
                    }))
                  }
                  className="syn-select px-2.5 py-1.5 text-xs"
                >
                  <option value={0.25}>1/16 拍</option>
                  <option value={0.5}>1/8 拍</option>
                  <option value={0}>自由节奏（贴合原声）</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="flex justify-between text-[11px] text-[#8a8d93]">
                  <span>灵敏度</span>
                  <span className="font-mono-num font-semibold text-black">
                    {Math.round(options.sensitivity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min={0.18}
                  max={0.92}
                  step={0.02}
                  value={options.sensitivity}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, sensitivity: Number(e.target.value) }))
                  }
                  className="syn-slider mt-1"
                />
                <span className="text-[10px] text-[#9ca3af]">偏高抓细节，偏低去杂音</span>
              </label>

              <div className="flex flex-col justify-between gap-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-black">
                  <input
                    type="checkbox"
                    checked={options.detectDrums}
                    onChange={(e) => setOptions((o) => ({ ...o, detectDrums: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-black"
                  />
                  <span>提取鼓组 (HPSS)</span>
                </label>

                <div className="flex items-center justify-between gap-1 text-[11px] text-[#8a8d93]">
                  <span>BPM</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          bpmOverride: Math.max(45, Math.round(activeBpm / 2)),
                        }))
                      }
                      className="rounded border border-[#e5e5e5] bg-[#f7f7f7] px-1.5 py-0.5 font-mono-num text-[10px] text-black hover:bg-[#eaeaea]"
                      title="半速纠正"
                    >
                      ÷2
                    </button>
                    <input
                      type="number"
                      min={45}
                      max={220}
                      placeholder={result ? String(result.meta.detectedBpm) : '自动'}
                      value={options.bpmOverride ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        setOptions((o) => ({
                          ...o,
                          bpmOverride: raw ? Math.max(45, Math.min(220, Number(raw))) : undefined,
                        }));
                      }}
                      className="syn-select w-14 px-1.5 py-0.5 text-center font-mono-num text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setOptions((o) => ({
                          ...o,
                          bpmOverride: Math.min(220, Math.round(activeBpm * 2)),
                        }))
                      }
                      className="rounded border border-[#e5e5e5] bg-[#f7f7f7] px-1.5 py-0.5 font-mono-num text-[10px] text-black hover:bg-[#eaeaea]"
                      title="倍速纠正"
                    >
                      ×2
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="rounded-[14px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-xs text-[#dc2626]">
              {error}
              {audioBuffer && (
                <button
                  type="button"
                  onClick={() => {
                    stopAnyPreview();
                    const baseName = (fileName || '原声导入').split('.').slice(0, -1).join('.') || '原声导入';
                    onImportProject(
                      {
                        id: `audio_${Date.now().toString(36)}`,
                        title: baseName,
                        bpm: 100,
                        timeSignature: { numerator: 4, denominator: 4 },
                        keySignature: { tonic: 0, mode: 'major' },
                        tracks: [],
                        sourceAudioName: fileName || '原声导入',
                      },
                      { buffer: audioBuffer, name: fileName || '原声导入' }
                    );
                    onClose();
                  }}
                  className="syn-pill-black mt-2.5 inline-flex h-8 items-center gap-1.5 px-3 text-[11px]"
                >
                  <Play className="h-3 w-3 fill-current text-[#76fb91]" />
                  <span>跳过扒谱，仅导入原声轨</span>
                </button>
              )}
            </div>
          )}

          {/* Swiss Barcode Progress Bar */}
          {isAnalyzing && progress && (
            <div className="rounded-[18px] border border-[#eaeaea] bg-white p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 font-medium text-black">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-black" />
                  <span>{progress.detail}</span>
                </span>
                <span className="font-mono-num font-semibold text-black">{progress.progress}%</span>
              </div>
              <div className="syn-barcode-track mt-2.5 flex h-3 w-full overflow-hidden">
                <div
                  className="h-full bg-[#76fb91] transition-all duration-300"
                  style={{ width: `${progress.progress}%` }}
                />
                <div className="h-full w-2 bg-black" />
              </div>
            </div>
          )}

          {/* Result Preview with A/B Sync Audition */}
          {result && !isAnalyzing && (
            <div className="space-y-3 rounded-[18px] border border-[#eaeaea] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e8ffed] text-[#16a34a]">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-black">
                      <FileAudio className="h-3.5 w-3.5 text-[#73767d]" />
                      <span>{fileName}</span>
                      <span className="rounded-full bg-black px-2 py-0.5 text-[10px] font-medium text-[#76fb91]">
                        {result.meta.engineUsed === 'neural' ? 'AI 神经 Basic Pitch' : '多分辨率 DSP'}
                      </span>
                      {result.meta.tuningOffsetCents ? (
                        <span className="rounded-full bg-[#f3f3f3] px-2 py-0.5 font-mono-num text-[10px] text-[#4b4d52]">
                          音准校准 {result.meta.tuningOffsetCents > 0 ? '+' : ''}
                          {result.meta.tuningOffsetCents}¢
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 font-mono-num text-[11px] text-[#666]">
                      {result.meta.durationSeconds.toFixed(1)}s ·{' '}
                      <strong className="text-black">{result.meta.detectedBpm} BPM</strong> ·{' '}
                      <strong className="text-black">
                        {getKeyInfo(result.meta.detectedKey).label} (
                        {getKeyInfo(result.meta.detectedKey).jianpuLabel})
                      </strong>{' '}
                      · <strong className="text-[#16a34a]">{result.meta.totalNotes}</strong> 音符
                    </div>
                    {result.meta.masteringSummary && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#4b4d52]">
                        <span className="rounded-full bg-[#e8ffed] px-2 py-0.5 font-medium text-[#166534]">
                          音色匹配母带已生成
                        </span>
                        <span className="truncate">{result.meta.masteringSummary}</span>
                      </div>
                    )}
                    {result.meta.fallbackReason && (
                      <div className="mt-0.5 text-[10px] text-[#b45309]">
                        注：AI 模型回退至增强 DSP（{result.meta.fallbackReason}）
                      </div>
                    )}
                  </div>
                </div>

                {/* Instant A/B Sync Audition Bar */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {audioBuffer && (
                    <button
                      type="button"
                      onClick={() => togglePreview('original')}
                      className={`flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-medium transition ${
                        previewMode === 'original'
                          ? 'bg-black text-white'
                          : 'border border-[#e6e6e6] bg-[#f7f7f7] text-black hover:bg-[#ededed]'
                      }`}
                    >
                      {previewMode === 'original' ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                      <span>原音频</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => togglePreview('score')}
                    className={`flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-medium transition ${
                      previewMode === 'score'
                        ? 'bg-black text-[#76fb91]'
                        : 'border border-[#e6e6e6] bg-[#f7f7f7] text-black hover:bg-[#ededed]'
                    }`}
                  >
                    {previewMode === 'score' ? (
                      <Square className="h-3 w-3 fill-current" />
                    ) : (
                      <Play className="h-3 w-3 fill-current" />
                    )}
                    <span>试听扒谱</span>
                  </button>

                  {audioBuffer && (
                    <button
                      type="button"
                      onClick={() => togglePreview('both')}
                      className={`flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-semibold transition ${
                        previewMode === 'both'
                          ? 'bg-black text-[#76fb91]'
                          : 'border border-[#76fb91] bg-[#effff2] text-black hover:bg-[#dcffe3]'
                      }`}
                      title="将原声与识别出的乐谱按零点同步叠播，直观检验识别准确度"
                    >
                      {previewMode === 'both' ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Headphones className="h-3 w-3" />
                      )}
                      <span>原声+扒谱对比</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-[12px] border border-[#ebebeb] bg-white">
                <canvas ref={specCanvasRef} width={780} height={116} className="block h-[116px] w-full" />
                {previewMode !== 'none' && previewProgress && (
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[#0a0a0a] shadow-[0_0_8px_#76fb91]"
                    style={{
                      left: `${Math.max(
                        0,
                        Math.min(
                          100,
                          (((result.meta.audioTrimStartSec ?? 0) + previewProgress.currentSec) /
                            Math.max(0.5, result.meta.durationSeconds)) *
                            100
                        )
                      )}%`,
                    }}
                  >
                    <span className="absolute -top-0.5 -left-1 h-2.5 w-2.5 rounded-full bg-[#76fb91] ring-2 ring-black" />
                  </div>
                )}
                <span className="pointer-events-none absolute top-1.5 right-2 rounded-full bg-white/85 px-2 py-0.5 text-[10px] text-[#52525b] backdrop-blur-xs">
                  {previewMode !== 'none' && previewProgress
                    ? `试听中 ${previewProgress.currentSec.toFixed(1)}s · 荧光绿为识别音符`
                    : '灰黑频谱 · 荧光绿为识别音符叠加'}
                </span>
              </div>

              {/* Real-time Now-Playing Instrument Stage Strip inside Preview */}
              {previewLiveSummary && (
                <LiveInstrumentStage
                  compact
                  summary={previewLiveSummary}
                  isPlaying={isScorePreviewing}
                  statusTag={
                    previewMode === 'original'
                      ? '原音频试听'
                      : previewMode === 'both'
                        ? '原声+扒谱'
                        : previewMode === 'score'
                          ? '此刻发声'
                          : '当前应用乐器'
                  }
                />
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {result.project.tracks.map((tr, idx) => {
                  const hint = result.meta.detectedInstrumentHints[idx];
                  const inst = INSTRUMENT_MAP[tr.instrument];
                  const live = previewLiveMap.get(tr.id);
                  const isSoundingNow = Boolean(!tr.muted && live?.isSounding);
                  const liveNoteText = live?.activeLabels.join(' · ') ?? '';
                  const isDrumTrack = Boolean(inst?.isPercussion);
                  const quickCandidates: InstrumentId[] = [];
                  if (hint?.instrument) quickCandidates.push(hint.instrument);
                  for (const alt of hint?.alternatives ?? []) {
                    if (!quickCandidates.includes(alt)) quickCandidates.push(alt);
                  }
                  if (!quickCandidates.includes(tr.instrument)) {
                    quickCandidates.unshift(tr.instrument);
                  }
                  return (
                    <div
                      key={tr.id}
                      className={`flex flex-col gap-2 rounded-[12px] border px-3 py-2.5 text-xs transition-all duration-150 ${
                        tr.muted
                          ? 'border-dashed border-[#d4d4d8] bg-[#f4f4f5] opacity-65'
                          : isSoundingNow
                            ? 'border-[#76fb91] bg-[#effff2] shadow-[0_4px_14px_rgba(118,251,145,0.28)]'
                            : 'border-[#f0f0f0] bg-[#fafafa]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-black">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full transition-transform ${
                                isSoundingNow ? 'scale-125 bg-[#16a34a] ring-4 ring-[#76fb91]/50' : ''
                              }`}
                              style={
                                tr.muted
                                  ? { backgroundColor: '#a1a1aa' }
                                  : !isSoundingNow
                                    ? { backgroundColor: tr.color }
                                    : undefined
                              }
                            />
                            <span className={`truncate ${tr.muted ? 'text-[#71717a] line-through' : ''}`}>
                              {tr.name}
                            </span>
                            {isSoundingNow && (
                              <MiniMeterBars active={true} intensity={live?.intensity ?? 0.65} />
                            )}
                          </div>
                          {/* Prominent Applied Instrument Banner */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                tr.muted
                                  ? 'bg-[#e4e4e7] text-[#71717a] line-through'
                                  : isSoundingNow
                                    ? 'bg-black text-[#76fb91] shadow-2xs'
                                    : 'bg-[#18181b] text-white'
                              }`}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{
                                  backgroundColor: tr.muted
                                    ? '#a1a1aa'
                                    : isSoundingNow
                                      ? '#76fb91'
                                      : inst?.accentColor ?? tr.color,
                                }}
                              />
                              <span>{inst?.name ?? tr.instrument}</span>
                            </span>
                            {tr.muted ? (
                              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#71717a]">
                                已关闭 · 不导入
                              </span>
                            ) : isSoundingNow && liveNoteText ? (
                              <span className="font-mono-num rounded-full border border-[#76fb91] bg-white px-2 py-0.5 text-[10px] font-semibold text-black">
                                正在发声 · {liveNoteText}
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#8a8d93]">
                                {inst ? CATEGORY_META[inst.category].label : ''}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[10.5px] leading-snug text-[#73767d]">
                            {hint ? hint.reason : inst?.description}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-black">
                            {tr.notes.length} 音符
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleTrackMuted(tr.id)}
                            title={
                              tr.muted
                                ? '恢复启用此轨道并纳入试听与导入'
                                : '关闭此轨道（试听静音且载入工作站时不导入）'
                            }
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                              tr.muted
                                ? 'border border-[#d4d4d8] bg-white text-[#52525b] hover:border-black hover:text-black'
                                : 'border border-[#e5e5e5] bg-white text-[#52525b] hover:border-[#ef4444]/40 hover:bg-[#fef2f2] hover:text-[#dc2626]'
                            }`}
                          >
                            {tr.muted ? (
                              <>
                                <VolumeX className="h-3 w-3" />
                                <span>已关闭</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                <span>启用中</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* 1-click restoration timbre chips + full instrument selector */}
                      <div className="flex flex-wrap items-center gap-1">
                        {quickCandidates.slice(0, 4).map((candId) => {
                          const cand = INSTRUMENT_MAP[candId];
                          if (!cand) return null;
                          const selected = tr.instrument === candId;
                          return (
                            <button
                              key={candId}
                              type="button"
                              onClick={() => handleChangeTrackInstrument(tr.id, candId)}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
                                selected
                                  ? 'bg-black text-[#76fb91]'
                                  : 'border border-[#e5e5e5] bg-white text-[#52525b] hover:border-black/30 hover:text-black'
                              }`}
                              title={`切换为「${cand.name}」试听还原效果`}
                            >
                              {cand.shortLabel}
                            </button>
                          );
                        })}

                        <select
                          value={tr.instrument}
                          onChange={(e) =>
                            handleChangeTrackInstrument(tr.id, e.target.value as InstrumentId)
                          }
                          aria-label={`${tr.name} 乐器音色`}
                          className="ml-auto max-w-[132px] rounded-full border border-[#e5e5e5] bg-white px-2 py-0.5 text-[10px] font-medium text-black outline-none hover:border-black/40"
                        >
                          {(['modern', 'classical', 'folk', 'electronic'] as InstrumentCategory[]).map(
                            (cat) => {
                              const catItems = INSTRUMENTS.filter(
                                (item) =>
                                  item.category === cat &&
                                  (isDrumTrack ? Boolean(item.isPercussion) : !item.isPercussion)
                              );
                              if (catItems.length === 0) return null;
                              return (
                                <optgroup key={cat} label={CATEGORY_META[cat].label}>
                                  {catItems.map((item) => (
                                    <option key={item.id} value={item.id}>
                                      {item.name}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            }
                          )}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const enabledTracks = result.project.tracks.filter((t) => !t.muted);
                const hasMutedTracks = enabledTracks.length < result.project.tracks.length;
                const canImport = enabledTracks.length > 0 || (keepOriginal && Boolean(audioBuffer));
                return (
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <label className="mr-auto flex items-center gap-1.5 text-[11px] font-medium text-[#4b4d52]">
                      <input
                        type="checkbox"
                        checked={keepOriginal}
                        onChange={(e) => setKeepOriginal(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#0a0a0a]"
                      />
                      保留原声轨（已自动对齐首拍零点）
                    </label>
                    <button
                      type="button"
                      onClick={onClose}
                      className="syn-squircle h-9 px-4 text-xs font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={!canImport}
                      onClick={() => {
                        stopAnyPreview();
                        const projectToImport: ScoreProject = hasMutedTracks
                          ? { ...result.project, tracks: enabledTracks }
                          : result.project;
                        onImportProject(
                          projectToImport,
                          keepOriginal && audioBuffer
                            ? {
                                buffer: audioBuffer,
                                name: fileName || '原声采样',
                                trimStartSec: result.meta.audioTrimStartSec ?? 0,
                              }
                            : undefined
                        );
                        onClose();
                      }}
                      className="syn-pill-black flex h-9 items-center gap-1.5 px-5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5 fill-current text-[#76fb91]" />
                      <span>
                        {hasMutedTracks
                          ? `仅载入已启用轨道 (${enabledTracks.length}/${result.project.tracks.length})`
                          : '载入工作站演奏'}
                      </span>
                    </button>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

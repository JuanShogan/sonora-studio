import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  CheckCircle2,
  FileAudio,
  Loader2,
  Mic,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { INSTRUMENT_MAP } from '../data/instruments';
import { PRESET_SCORES } from '../data/presets';
import {
  DEFAULT_TRANSCRIPTION_OPTIONS,
  TranscriptionProgress,
} from '../transcription/audioTranscriber';
import { runAudioTranscription } from '../transcription/runTranscription';
import { ScoreProject, TranscriptionMode, TranscriptionOptions, TranscriptionResult } from '../types/music';
import { parseMidiFile } from '../utils/midiCodec';
import { getKeyInfo } from '../utils/musicTheory';

interface AudioTranscriberModalProps {
  open: boolean;
  onClose: () => void;
  onImportProject: (project: ScoreProject) => void;
}

export const AudioTranscriberModal: React.FC<AudioTranscriberModalProps> = ({
  open,
  onClose,
  onImportProject,
}) => {
  const [options, setOptions] = useState<TranscriptionOptions>({ ...DEFAULT_TRANSCRIPTION_OPTIONS });
  const [fileName, setFileName] = useState<string>('');
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progress, setProgress] = useState<TranscriptionProgress | null>(null);
  const [result, setResult] = useState<TranscriptionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Original audio A/B playback
  const [isPlayingOriginal, setIsPlayingOriginal] = useState(false);
  const originalSrcRef = useRef<AudioBufferSourceNode | null>(null);

  // Microphone recording state
  const [isMicRecording, setIsMicRecording] = useState(false);
  const [micSeconds, setMicSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const micChunksRef = useRef<Blob[]>([]);
  const micTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stopOriginalPlayback = () => {
    if (originalSrcRef.current) {
      try {
        originalSrcRef.current.stop();
      } catch {
        // ignore
      }
      originalSrcRef.current = null;
    }
    setIsPlayingOriginal(false);
  };

  useEffect(() => {
    if (!open) {
      stopOriginalPlayback();
    }
  }, [open]);

  // Draw Spectrogram + Waveform preview when result arrives
  useEffect(() => {
    const canvas = specCanvasRef.current;
    if (!canvas || !result) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#090d16';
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
          // Deep indigo -> amber -> warm white spectrogram palette
          const red = Math.min(255, Math.floor(v * 340));
          const green = Math.min(255, Math.floor(Math.pow(v, 1.5) * 230));
          const blue = Math.min(255, Math.floor((1 - v) * 140 + v * 90));
          ctx.fillStyle = `rgba(${red}, ${green}, ${blue}, ${Math.min(0.95, v * 1.1)})`;
          ctx.fillRect(c * cellW, h - (r + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
        }
      }
    }

    // Overlay subtle waveform silhouette at bottom
    const peaks = result.meta.waveformPeaks;
    if (peaks.length > 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      const midY = h * 0.84;
      for (let i = 0; i < peaks.length; i++) {
        const x = (i / (peaks.length - 1)) * w;
        const amp = peaks[i] * (h * 0.14);
        if (i === 0) ctx.moveTo(x, midY - amp);
        else ctx.lineTo(x, midY - amp);
      }
      ctx.stroke();
    }
  }, [result]);

  if (!open) return null;

  const analyzeBuffer = async (buf: AudioBuffer, name: string, opts: TranscriptionOptions) => {
    stopOriginalPlayback();
    setIsAnalyzing(true);
    setError(null);
    setResult(null);
    setProgress({ stage: 'init', progress: 4, detail: '正在启动音频扒谱引擎...' });
    try {
      const res = await runAudioTranscription(buf, name, opts, (p) => setProgress(p));
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '音频识别失败，请更换音频文件重试');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    setError(null);
    stopOriginalPlayback();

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
      setProgress({ stage: 'decode', progress: 5, detail: `正在解码音频文件 ${file.name}...` });
      const arr = await file.arrayBuffer();
      const decoded = await audioEngine.decodeAudioFile(arr);
      setAudioBuffer(decoded);
      await analyzeBuffer(decoded, file.name, options);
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
    stopOriginalPlayback();
    setIsAnalyzing(true);
    setFileName('演示音频_小星星合奏.wav');
    setProgress({ stage: 'demo', progress: 4, detail: '正在渲染一段真实 WAV 测试音频用于扒谱演示...' });
    try {
      const demoProject = PRESET_SCORES[PRESET_SCORES.length - 1]; // Twinkle demo
      const wavBlob = await audioEngine.renderProjectToWav(demoProject);
      const arr = await wavBlob.arrayBuffer();
      const decoded = await audioEngine.decodeAudioFile(arr);
      setAudioBuffer(decoded);
      await analyzeBuffer(decoded, '演示音频_小星星合奏.wav', options);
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
    stopOriginalPlayback();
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
          setProgress({ stage: 'decode', progress: 5, detail: '正在解码麦克风录音...' });
          const arr = await blob.arrayBuffer();
          const decoded = await audioEngine.decodeAudioFile(arr);
          setAudioBuffer(decoded);
          await analyzeBuffer(decoded, '麦克风录音扒谱.webm', {
            ...options,
            mode: 'melody',
          });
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

  const toggleOriginalPlay = () => {
    if (isPlayingOriginal) {
      stopOriginalPlayback();
      return;
    }
    if (!audioBuffer) return;
    const ctx = audioEngine.ensureContext();
    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);
    src.onended = () => setIsPlayingOriginal(false);
    src.start(0);
    originalSrcRef.current = src;
    setIsPlayingOriginal(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#111622] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-400/30">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">智能音频识别扒谱 & MIDI 导入</h3>
              <p className="text-xs text-slate-400">
                纯浏览器本地 DSP 引擎（HPSS 谐波打击分离 + 迭代谐波梳多音高追踪 + 自动调性/测速/分轨）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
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
              className="md:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-700 bg-[#0d121d] px-4 py-6 text-center transition hover:border-amber-400/70 hover:bg-[#131a29]"
            >
              <Upload className="h-7 w-7 text-amber-400" />
              <div className="mt-2 text-sm font-medium text-slate-100">
                拖拽或点击选择音乐文件进行扒谱
              </div>
              <div className="mt-1 text-xs text-slate-400">
                支持 MP3 / WAV / OGG / M4A / FLAC 音频自动识别，也支持直接导入标准 MIDI (.mid)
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
                className={`flex flex-1 flex-col items-center justify-center rounded-xl border px-3 py-3 text-center transition ${
                  isMicRecording
                    ? 'animate-pulse border-rose-500 bg-rose-500/20 text-rose-100'
                    : 'border-slate-700/80 bg-[#151c2c] text-slate-200 hover:border-rose-400/60 hover:bg-[#1a2235]'
                }`}
              >
                {isMicRecording ? (
                  <>
                    <Square className="h-5 w-5 fill-rose-400 text-rose-400" />
                    <span className="mt-1.5 text-xs font-semibold">停止录音 ({micSeconds}s)</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-5 w-5 text-rose-400" />
                    <span className="mt-1.5 text-xs font-semibold">麦克风哼唱 / 实录扒谱</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">清唱或实录乐器即刻转谱</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleGenerateDemoAudio()}
                disabled={isAnalyzing || isMicRecording}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20"
              >
                <Wand2 className="h-4 w-4 text-amber-400" />
                <span>无素材？一键生成测试音频体验扒谱</span>
              </button>
            </div>
          </div>

          {/* Recognition Parameters */}
          <div className="rounded-xl border border-slate-800 bg-[#0d121d] p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-400" />
                <span>识别引擎参数设置</span>
              </div>
              {audioBuffer && !isAnalyzing && (
                <button
                  type="button"
                  onClick={() => void analyzeBuffer(audioBuffer, fileName, options)}
                  className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>按新参数重新识别</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">分轨识别模式</span>
                <select
                  value={options.mode}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, mode: e.target.value as TranscriptionMode }))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none focus:border-amber-400"
                >
                  <option value="multitrack">智能多轨分离（旋律/和声/贝斯）</option>
                  <option value="piano">全音域钢琴单轨（多音和弦）</option>
                  <option value="melody">纯净主旋律（适合人声/独奏）</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">节奏量化对齐</span>
                <select
                  value={options.quantizeGrid}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, quantizeGrid: Number(e.target.value) as 0 | 0.25 | 0.5 }))
                  }
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100 outline-none focus:border-amber-400"
                >
                  <option value={0.25}>十六分音符 (1/16 拍)</option>
                  <option value={0.5}>八分音符 (1/8 拍 · 谱面更整洁)</option>
                  <option value={0}>自由节奏（保留原始演奏起伏）</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="flex justify-between text-slate-400">
                  <span>音符灵敏度</span>
                  <span className="font-mono-num text-amber-300">{Math.round(options.sensitivity * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.2}
                  max={0.88}
                  step={0.02}
                  value={options.sensitivity}
                  onChange={(e) => setOptions((o) => ({ ...o, sensitivity: Number(e.target.value) }))}
                  className="mt-1 accent-amber-400"
                />
              </label>

              <div className="flex flex-col justify-center gap-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-slate-300">
                  <input
                    type="checkbox"
                    checked={options.detectDrums}
                    onChange={(e) => setOptions((o) => ({ ...o, detectDrums: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-amber-400"
                  />
                  <span>提取打击乐鼓组轨 (HPSS)</span>
                </label>
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>最大复音数</span>
                  <select
                    value={options.maxPolyphony}
                    onChange={(e) => setOptions((o) => ({ ...o, maxPolyphony: Number(e.target.value) }))}
                    className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-200"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} 声部
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Progress Bar */}
          {isAnalyzing && progress && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 font-medium text-amber-200">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                  <span>{progress.detail}</span>
                </span>
                <span className="font-mono-num text-amber-300">{progress.progress}%</span>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-sky-400 transition-all duration-300"
                  style={{ width: `${progress.progress}%` }}
                />
              </div>
            </div>
          )}

          {/* Result Preview Card */}
          {result && !isAnalyzing && (
            <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-[#0d141d] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-white">
                      <FileAudio className="h-4 w-4 text-sky-400" />
                      <span>{fileName}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      时长 {result.meta.durationSeconds.toFixed(1)} 秒 · 测速{' '}
                      <strong className="text-amber-300">{result.meta.detectedBpm} BPM</strong> · 调性{' '}
                      <strong className="text-sky-300">
                        {getKeyInfo(result.meta.detectedKey).label} ({getKeyInfo(result.meta.detectedKey).jianpuLabel})
                      </strong>{' '}
                      · 共识别 <strong className="text-emerald-300">{result.meta.totalNotes}</strong> 个音符
                    </div>
                  </div>
                </div>

                {audioBuffer && (
                  <button
                    type="button"
                    onClick={toggleOriginalPlay}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      isPlayingOriginal
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-400/60'
                    }`}
                  >
                    {isPlayingOriginal ? (
                      <>
                        <Square className="h-3.5 w-3.5 fill-current" />
                        <span>停止原音频</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>试听原始音频</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Spectrogram + Waveform Canvas */}
              <div className="overflow-hidden rounded-lg border border-slate-800">
                <canvas ref={specCanvasRef} width={780} height={110} className="block h-[110px] w-full" />
              </div>

              {/* Track Breakdown */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {result.project.tracks.map((tr, idx) => {
                  const hint = result.meta.detectedInstrumentHints[idx];
                  const inst = INSTRUMENT_MAP[tr.instrument];
                  return (
                    <div
                      key={tr.id}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#131b2a] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-slate-100">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tr.color }} />
                          <span className="truncate">{tr.name}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          推荐音色：{inst?.name} {hint ? `· ${hint.reason}` : ''}
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 rounded bg-slate-900 px-2 py-0.5 font-mono-num text-[11px] text-amber-300">
                        {tr.notes.length} 音符
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Load CTA */}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopOriginalPlayback();
                    onImportProject(result.project);
                    onClose();
                  }}
                  className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:brightness-110"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>载入工作站并开始演奏与编谱</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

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
  onImportProject: (project: ScoreProject, audio?: { buffer: AudioBuffer; name: string }) => void;
}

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
          // Synetica light-mode Swiss ink + electric mint peak spectrogram
          if (v > 0.56) {
            ctx.fillStyle = `rgba(118, 251, 145, ${Math.min(1, v * 1.1)})`;
          } else {
            ctx.fillStyle = `rgba(15, 15, 18, ${Math.min(0.82, v * 1.2)})`;
          }
          ctx.fillRect(c * cellW, h - (r + 1) * cellH, Math.ceil(cellW), Math.ceil(cellH));
        }
      }
    }

    // Crisp 1px monochrome waveform trace at bottom
    const peaks = result.meta.waveformPeaks;
    if (peaks.length > 0) {
      ctx.strokeStyle = '#0a0a0a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      const midY = h * 0.88;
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[#e6e6e6] bg-white shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f0f0f0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="syn-brand-pill flex h-7 w-7 items-center justify-center rounded-full text-black">
              <AudioLines className="h-3.5 w-3.5" />
            </span>
            <div>
              <h3 className="font-display text-base font-semibold text-black">音频扒谱 / MIDI 导入</h3>
              <p className="text-[11px] text-[#8a8d93]">本地 DSP 频谱识别 · 零上传</p>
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
              className="md:col-span-2 flex cursor-pointer flex-col items-center justify-center rounded-[18px] border border-dashed border-[#cccccc] bg-white px-4 py-6 text-center transition hover:border-black hover:bg-[#f9fffa]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#f2f2f2] text-black">
                <Upload className="h-4 w-4" />
              </span>
              <div className="mt-2.5 text-sm font-semibold text-black">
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
                className={`flex flex-1 flex-col items-center justify-center rounded-[16px] border px-3 py-3 text-center transition ${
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
                    <span className="mt-1.5 text-xs font-semibold">麦克风实录扒谱</span>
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
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-black">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#52525b]" />
                <span>识别参数</span>
              </div>
              {audioBuffer && !isAnalyzing && (
                <button
                  type="button"
                  onClick={() => void analyzeBuffer(audioBuffer, fileName, options)}
                  className="syn-pill-black flex h-7 items-center gap-1 px-3 text-[11px]"
                >
                  <Sparkles className="h-3 w-3 text-[#76fb91]" />
                  <span>重新识别</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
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
                <span className="text-[11px] text-[#8a8d93]">量化网格</span>
                <select
                  value={options.quantizeGrid}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, quantizeGrid: Number(e.target.value) as 0 | 0.25 | 0.5 }))
                  }
                  className="syn-select px-2.5 py-1.5 text-xs"
                >
                  <option value={0.25}>1/16 拍</option>
                  <option value={0.5}>1/8 拍</option>
                  <option value={0}>自由节奏</option>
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
                  min={0.2}
                  max={0.88}
                  step={0.02}
                  value={options.sensitivity}
                  onChange={(e) => setOptions((o) => ({ ...o, sensitivity: Number(e.target.value) }))}
                  className="syn-slider mt-1"
                />
              </label>

              <div className="flex flex-col justify-center gap-1.5">
                <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-black">
                  <input
                    type="checkbox"
                    checked={options.detectDrums}
                    onChange={(e) => setOptions((o) => ({ ...o, detectDrums: e.target.checked }))}
                    className="h-3.5 w-3.5 accent-black"
                  />
                  <span>提取鼓组 (HPSS)</span>
                </label>
                <div className="flex items-center justify-between text-[11px] text-[#8a8d93]">
                  <span>最大复音</span>
                  <select
                    value={options.maxPolyphony}
                    onChange={(e) => setOptions((o) => ({ ...o, maxPolyphony: Number(e.target.value) }))}
                    className="syn-select px-2 py-0.5 font-mono-num text-[11px]"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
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
                    stopOriginalPlayback();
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

          {/* Result Preview */}
          {result && !isAnalyzing && (
            <div className="space-y-3 rounded-[18px] border border-[#eaeaea] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#e8ffed] text-[#16a34a]">
                    <CheckCircle2 className="h-4 w-4" />
                  </span>
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-black">
                      <FileAudio className="h-3.5 w-3.5 text-[#73767d]" />
                      <span>{fileName}</span>
                    </div>
                    <div className="mt-0.5 font-mono-num text-[11px] text-[#666]">
                      {result.meta.durationSeconds.toFixed(1)}s ·{' '}
                      <strong className="text-black">{result.meta.detectedBpm} BPM</strong> ·{' '}
                      <strong className="text-black">
                        {getKeyInfo(result.meta.detectedKey).label} ({getKeyInfo(result.meta.detectedKey).jianpuLabel})
                      </strong>{' '}
                      · <strong className="text-[#16a34a]">{result.meta.totalNotes}</strong> 音符
                    </div>
                  </div>
                </div>

                {audioBuffer && (
                  <button
                    type="button"
                    onClick={toggleOriginalPlay}
                    className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition ${
                      isPlayingOriginal
                        ? 'bg-black text-white'
                        : 'border border-[#e6e6e6] bg-[#f7f7f7] text-black hover:bg-[#ededed]'
                    }`}
                  >
                    {isPlayingOriginal ? (
                      <>
                        <Square className="h-3 w-3 fill-current" />
                        <span>停止原音频</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        <span>试听原音频</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-[12px] border border-[#ebebeb] bg-white">
                <canvas ref={specCanvasRef} width={780} height={106} className="block h-[106px] w-full" />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {result.project.tracks.map((tr, idx) => {
                  const hint = result.meta.detectedInstrumentHints[idx];
                  const inst = INSTRUMENT_MAP[tr.instrument];
                  return (
                    <div
                      key={tr.id}
                      className="flex items-center justify-between rounded-[12px] border border-[#f0f0f0] bg-[#fafafa] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-semibold text-black">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: tr.color }} />
                          <span className="truncate">{tr.name}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[#73767d]">
                          {inst?.name} {hint ? `· ${hint.reason}` : ''}
                        </div>
                      </div>
                      <span className="ml-2 shrink-0 rounded-full bg-white px-2.5 py-0.5 font-mono-num text-[11px] font-semibold text-black">
                        {tr.notes.length} 音符
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <label className="mr-auto flex items-center gap-1.5 text-[11px] font-medium text-[#4b4d52]">
                  <input
                    type="checkbox"
                    checked={keepOriginal}
                    onChange={(e) => setKeepOriginal(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#0a0a0a]"
                  />
                  保留原声轨（原声演奏）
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
                  onClick={() => {
                    stopOriginalPlayback();
                    onImportProject(
                      result.project,
                      keepOriginal && audioBuffer
                        ? { buffer: audioBuffer, name: fileName || '原声采样' }
                        : undefined
                    );
                    onClose();
                  }}
                  className="syn-pill-black flex h-9 items-center gap-1.5 px-5 text-xs"
                >
                  <Play className="h-3.5 w-3.5 fill-current text-[#76fb91]" />
                  <span>载入工作站演奏</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

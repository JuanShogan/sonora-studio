import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  Download,
  FileJson,
  FileMusic,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  Sliders,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine, PlaybackStateSnapshot } from './audio/audioEngine';
import { AudioTranscriberModal } from './components/AudioTranscriberModal';
import { InstrumentPickerModal } from './components/InstrumentPickerModal';
import { JianpuView } from './components/JianpuView';
import { PianoRollView } from './components/PianoRollView';
import { SpectrumVisualizer } from './components/SpectrumVisualizer';
import { StaffView } from './components/StaffView';
import { VirtualInstrumentDeck } from './components/VirtualInstrumentDeck';
import { INSTRUMENT_MAP } from './data/instruments';
import { cloneProject, PRESET_SCORES } from './data/presets';
import { InstrumentId, NoteEvent, ScoreProject, ScoreViewTab, Track } from './types/music';
import { exportScoreToMidi } from './utils/midiCodec';
import {
  createId,
  formatBeatPosition,
  getScoreTotalBeats,
  KEY_OPTIONS,
} from './utils/musicTheory';
import { triggerBlobDownload } from './utils/wavEncoder';

const TRACK_COLORS = ['#f59e0b', '#38bdf8', '#fb7185', '#34d399', '#a78bfa', '#f97316', '#2dd4bf', '#ec4899'];

export default function App() {
  const [project, setProject] = useState<ScoreProject>(() => cloneProject(PRESET_SCORES[0]));
  const [undoStack, setUndoStack] = useState<ScoreProject[]>([]);
  const [redoStack, setRedoStack] = useState<ScoreProject[]>([]);

  const [selectedTrackId, setSelectedTrackId] = useState<string>(() => PRESET_SCORES[0].tracks[0].id);
  const [activeTab, setActiveTab] = useState<ScoreViewTab>('pianoroll');
  const [loop, setLoop] = useState(true);
  const [metronome, setMetronome] = useState(false);
  const [masterVol, setMasterVol] = useState(0.86);
  const [isRecording, setIsRecording] = useState(false);

  const [playback, setPlayback] = useState<PlaybackStateSnapshot>({
    isPlaying: false,
    currentBeat: 0,
    activeNotesByTrack: {},
  });

  // Modals & menus
  const [pickerTrackId, setPickerTrackId] = useState<string | null>(null);
  const [transcriberOpen, setTranscriberOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  // Sync project & transport settings into AudioEngine
  useEffect(() => {
    audioEngine.setProject(project);
  }, [project]);

  useEffect(() => {
    audioEngine.setLoop(loop);
  }, [loop]);

  useEffect(() => {
    audioEngine.setMetronome(metronome);
  }, [metronome]);

  useEffect(() => {
    audioEngine.setMasterVolume(masterVol);
  }, [masterVol]);

  useEffect(() => {
    return audioEngine.subscribe(setPlayback);
  }, []);

  // Commit project mutation with undo history
  const mutateProject = useCallback((updater: (prev: ScoreProject) => ScoreProject, recordHistory = true) => {
    setProject((prev) => {
      const next = updater(prev);
      if (recordHistory) {
        setUndoStack((stack) => [...stack.slice(-39), prev]);
        setRedoStack([]);
      }
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setProject((curr) => {
        setRedoStack((r) => [...r.slice(-39), curr]);
        return previous;
      });
      return stack.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setProject((curr) => {
        setUndoStack((u) => [...u.slice(-39), curr]);
        return next;
      });
      return stack.slice(0, -1);
    });
  }, []);

  // Global keyboard shortcuts: Space = Play/Pause, Ctrl+Z = Undo, Ctrl+Y = Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space' && !transcriberOpen && !pickerTrackId) {
        e.preventDefault();
        if (playback.isPlaying) audioEngine.pause();
        else audioEngine.play();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playback.isPlaying, transcriberOpen, pickerTrackId, handleUndo, handleRedo]);

  // Close menus on outside click
  useEffect(() => {
    const close = () => {
      setPresetMenuOpen(false);
      setExportMenuOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const activeTrack = useMemo(
    () => project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0],
    [project.tracks, selectedTrackId]
  );

  const totalBeats = useMemo(
    () => getScoreTotalBeats(project.tracks, project.timeSignature.numerator || 4),
    [project.tracks, project.timeSignature.numerator]
  );

  const loadProject = useCallback(
    (next: ScoreProject, message?: string) => {
      audioEngine.stop();
      setIsRecording(false);
      setUndoStack([]);
      setRedoStack([]);
      setProject(next);
      setSelectedTrackId(next.tracks[0]?.id ?? '');
      if (message) showToast(message);
    },
    [showToast]
  );

  const handleUpdateTrackNotes = useCallback(
    (trackId: string, notes: NoteEvent[]) => {
      mutateProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, notes } : t)),
      }));
    },
    [mutateProject]
  );

  const handleUpdateTrack = useCallback(
    (trackId: string, patch: Partial<Track>, recordHistory = false) => {
      mutateProject(
        (prev) => ({
          ...prev,
          tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
        }),
        recordHistory
      );
    },
    [mutateProject]
  );

  const handleAddTrack = () => {
    const idx = project.tracks.length;
    const defaultInst: InstrumentId = idx % 3 === 0 ? 'grand_piano' : idx % 3 === 1 ? 'guzheng' : 'violin';
    const newTrack: Track = {
      id: createId('trk'),
      name: `${INSTRUMENT_MAP[defaultInst].name} ${idx + 1}`,
      instrument: defaultInst,
      color: TRACK_COLORS[idx % TRACK_COLORS.length],
      volume: 0.82,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [],
    };
    mutateProject((prev) => ({ ...prev, tracks: [...prev.tracks, newTrack] }));
    setSelectedTrackId(newTrack.id);
    setPickerTrackId(newTrack.id);
  };

  const handleDeleteTrack = (trackId: string) => {
    if (project.tracks.length <= 1) {
      showToast('至少需要保留 1 个乐器轨');
      return;
    }
    const remaining = project.tracks.filter((t) => t.id !== trackId);
    mutateProject((prev) => ({ ...prev, tracks: remaining }));
    if (selectedTrackId === trackId) {
      setSelectedTrackId(remaining[0]?.id ?? '');
    }
  };

  const handleToggleRecord = () => {
    if (!isRecording) {
      setIsRecording(true);
      if (!playback.isPlaying) {
        setMetronome(true);
        audioEngine.setMetronome(true);
        audioEngine.play();
      }
      showToast('已开启实时弹奏录谱：敲击虚拟键盘或电脑键盘即可写入当前轨');
    } else {
      setIsRecording(false);
      showToast('已停止实时录谱');
    }
  };

  const handleRecordLiveNote = useCallback(
    (midi: number, durationBeats = 0.5) => {
      if (!activeTrack) return;
      const rawBeat = audioEngine.getCurrentBeat();
      const snappedBeat = Math.max(0, Math.round(rawBeat * 4) / 4);
      const newNote: NoteEvent = {
        id: createId('rec'),
        midi,
        startBeat: snappedBeat,
        durationBeats,
        velocity: 0.86,
      };
      mutateProject(
        (prev) => ({
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.id === activeTrack.id ? { ...t, notes: [...t.notes, newNote] } : t
          ),
        }),
        false
      );
    },
    [activeTrack, mutateProject]
  );

  const handleExportMidi = () => {
    const bytes = exportScoreToMidi(project);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/midi' });
    triggerBlobDownload(blob, `${project.title || 'sonora-score'}.mid`);
    showToast('已导出标准 MIDI (.mid) 乐谱文件');
  };

  const handleExportWav = async () => {
    setIsExportingWav(true);
    setExportMenuOpen(false);
    showToast('正在离线渲染多轨乐器与音乐厅混响 WAV...');
    try {
      const wavBlob = await audioEngine.renderProjectToWav(project);
      triggerBlobDownload(wavBlob, `${project.title || 'sonora-mix'}.wav`);
      showToast('高音质立体声 WAV 音频渲染完成并已下载');
    } catch (err) {
      showToast(`WAV 渲染失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${project.title || 'sonora-project'}.sonora.json`);
    showToast('已保存 Sonora 工程文件 (.json)');
  };

  const handleImportJson = async (file: File) => {
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt) as ScoreProject;
      if (!parsed || !Array.isArray(parsed.tracks)) {
        throw new Error('工程文件格式无效');
      }
      loadProject(parsed, `已载入工程「${parsed.title}」`);
    } catch (err) {
      showToast(`读取工程失败：${err instanceof Error ? err.message : 'JSON 无效'}`);
    }
  };

  const handleCreateBlank = () => {
    const blank: ScoreProject = {
      id: createId('proj'),
      title: '未命名新作品',
      subtitle: '自由编曲与演奏工坊',
      bpm: 108,
      timeSignature: { numerator: 4, denominator: 4 },
      keySignature: { tonic: 0, mode: 'major' },
      tracks: [
        {
          id: createId('trk'),
          name: '音乐会三角钢琴',
          instrument: 'grand_piano',
          color: '#f59e0b',
          volume: 0.86,
          pan: 0,
          muted: false,
          solo: false,
          transpose: 0,
          notes: [],
        },
      ],
    };
    loadProject(blank, '已新建空白乐谱工程');
  };

  const pickerTrack = pickerTrackId ? project.tracks.find((t) => t.id === pickerTrackId) : null;
  const currentKeyValue = `${project.keySignature.tonic}:${project.keySignature.mode}`;
  const activeDeckMidis = activeTrack ? playback.activeNotesByTrack[activeTrack.id] ?? [] : [];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      {/* ===== Top Studio Header & Transport Bar ===== */}
      <header className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#101521] px-3 py-2 shadow-md">
        {/* Left: Brand & Project Title */}
        <div className="flex items-center gap-3">
          {typeof window !== 'undefined' && window.location.pathname.includes('/sonora-studio') && (
            <a
              href="../"
              className="flex items-center gap-1 rounded-lg border border-slate-700/90 bg-slate-900/90 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:border-amber-400/60 hover:text-amber-200"
              title="返回 SHOGAN LAB 精密造物所"
            >
              <span>←</span>
              <span className="hidden sm:inline">SHOGAN LAB</span>
            </a>
          )}
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20">
              <Music className="h-4.5 w-4.5 stroke-[2.5]" />
            </div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight text-white">
                Sonora <span className="text-amber-400">Studio</span>
              </div>
              <div className="text-[10px] text-slate-400">声律工坊 · 模拟演奏与扒谱</div>
            </div>
          </div>

          <div className="hidden h-6 w-px bg-slate-800 md:block" />

          <input
            type="text"
            value={project.title}
            onChange={(e) => mutateProject((p) => ({ ...p, title: e.target.value }), false)}
            className="hidden w-48 truncate rounded-lg border border-transparent bg-slate-900/60 px-2.5 py-1 text-xs font-medium text-slate-100 outline-none transition hover:border-slate-700 focus:border-amber-400/70 focus:bg-slate-900 md:block lg:w-60"
            title="点击修改曲目名称"
          />
        </div>

        {/* Center: Transport Controls + Tempo / Key / Meter */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0b0f18] p-1">
            <button
              type="button"
              onClick={() => (playback.isPlaying ? audioEngine.pause() : audioEngine.play())}
              className={`flex h-8 w-9 items-center justify-center rounded-lg transition ${
                playback.isPlaying
                  ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30'
                  : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
              title="播放 / 暂停 (Space)"
            >
              {playback.isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current pl-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => audioEngine.stop()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
              title="停止并回到开头"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                loop ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="循环播放"
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMetronome((v) => !v)}
              className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition ${
                metronome
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
              title="节拍器"
            >
              <span>节拍器</span>
            </button>

            <div className="mx-1 hidden h-5 w-px bg-slate-800 sm:block" />

            {/* Measure:Beat Digital Readout */}
            <div
              className="hidden min-w-[66px] rounded bg-slate-950 px-2 py-1 text-center font-mono-num text-xs font-semibold text-amber-300 ring-1 ring-slate-800 sm:block"
              title="当前 小节:拍:分拍"
            >
              {formatBeatPosition(playback.currentBeat, project.timeSignature.numerator || 4)}
            </div>

            <div className="hidden lg:block">
              <SpectrumVisualizer active={playback.isPlaying} />
            </div>
          </div>

          {/* BPM / Key / TimeSig */}
          <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0b0f18] px-2.5 py-1 text-xs">
            <label className="flex items-center gap-1 text-slate-400" title="演奏速度 (BPM)">
              <span className="text-[10px]">BPM</span>
              <input
                type="number"
                min={45}
                max={220}
                value={project.bpm}
                onChange={(e) => {
                  const val = Math.max(45, Math.min(220, Number(e.target.value) || 100));
                  mutateProject((p) => ({ ...p, bpm: val }), false);
                }}
                className="w-16 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-center font-mono-num text-amber-300 outline-none focus:border-amber-400"
              />
            </label>

            <select
              value={currentKeyValue}
              onChange={(e) => {
                const [tStr, mode] = e.target.value.split(':');
                mutateProject((p) => ({
                  ...p,
                  keySignature: { tonic: Number(tStr), mode: mode as 'major' | 'minor' },
                }));
              }}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-200 outline-none focus:border-amber-400"
              title="乐谱调号（实时同步简谱与五线谱）"
            >
              {KEY_OPTIONS.map((k) => (
                <option key={`${k.tonic}:${k.mode}`} value={`${k.tonic}:${k.mode}`}>
                  {k.label} ({k.jianpuLabel})
                </option>
              ))}
            </select>

            <select
              value={`${project.timeSignature.numerator}/${project.timeSignature.denominator}`}
              onChange={(e) => {
                const [n, d] = e.target.value.split('/').map(Number);
                mutateProject((p) => ({
                  ...p,
                  timeSignature: { numerator: n, denominator: d },
                }));
              }}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono-num text-slate-200 outline-none focus:border-amber-400"
              title="拍号"
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
              <option value="2/4">2/4</option>
            </select>
          </div>
        </div>

        {/* Right: Audio Transcribe CTA, Presets, Undo/Redo, Export */}
        <div className="flex items-center gap-1.5">
          <div className="hidden items-center rounded-lg border border-slate-800 bg-slate-900/70 sm:flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="p-1.5 text-slate-300 hover:text-white disabled:opacity-30"
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="p-1.5 text-slate-300 hover:text-white disabled:opacity-30"
              title="重做 (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Primary CTA: Audio Transcribe / Import */}
          <button
            type="button"
            onClick={() => setTranscriberOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-110"
          >
            <AudioLines className="h-4 w-4" />
            <span>音频扒谱 / 导入</span>
          </button>

          {/* Preset Library Dropdown */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setPresetMenuOpen((v) => !v);
                setExportMenuOpen(false);
              }}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-400/50 hover:text-white"
            >
              <BookOpen className="h-3.5 w-3.5 text-amber-400" />
              <span>预设曲库</span>
            </button>

            {presetMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-72 overflow-hidden rounded-xl border border-slate-700 bg-[#141a28] py-1.5 shadow-2xl">
                <div className="px-3 py-1 text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  精选多乐器合奏示范曲
                </div>
                {PRESET_SCORES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      loadProject(cloneProject(preset), `已载入示范曲「${preset.title}」`);
                      setPresetMenuOpen(false);
                    }}
                    className={`flex w-full flex-col px-3 py-2 text-left transition hover:bg-slate-800/80 ${
                      project.id === preset.id ? 'bg-amber-500/10' : ''
                    }`}
                  >
                    <span className="text-xs font-semibold text-slate-100">{preset.title}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">{preset.subtitle}</span>
                  </button>
                ))}
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    handleCreateBlank();
                    setPresetMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-sky-300 hover:bg-slate-800/80"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建空白乐谱工程</span>
                </button>
              </div>
            )}
          </div>

          {/* Export Dropdown */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setExportMenuOpen((v) => !v);
                setPresetMenuOpen(false);
              }}
              disabled={isExportingWav}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400/50 hover:text-white"
            >
              {isExportingWav ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              ) : (
                <Download className="h-3.5 w-3.5 text-sky-400" />
              )}
              <span>导出</span>
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-52 overflow-hidden rounded-xl border border-slate-700 bg-[#141a28] py-1.5 text-xs shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    handleExportMidi();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-200 hover:bg-slate-800"
                >
                  <FileMusic className="h-3.5 w-3.5 text-amber-400" />
                  <span>导出标准 MIDI (.mid)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWav()}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-200 hover:bg-slate-800"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>渲染立体声音频 (.wav)</span>
                </button>
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    handleExportJson();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-200 hover:bg-slate-800"
                >
                  <FileJson className="h-3.5 w-3.5 text-sky-400" />
                  <span>保存工程文件 (.json)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    jsonInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-200 hover:bg-slate-800"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-purple-400" />
                  <span>打开工程文件 (.json)</span>
                </button>
              </div>
            )}
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportJson(f);
                e.target.value = '';
              }}
            />
          </div>
        </div>
      </header>

      {/* ===== Main Studio Workspace (Left Track Mixer + Right Score Stage) ===== */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Multi-Track Mixer & Instrument Rack */}
        <aside className="flex w-[264px] shrink-0 flex-col border-r border-slate-800/90 bg-[#0e131e]">
          <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Sliders className="h-3.5 w-3.5 text-amber-400" />
              <span>多轨乐器混音台</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono-num text-[10px] text-slate-400">
                {project.tracks.length}
              </span>
            </div>
            <button
              type="button"
              onClick={handleAddTrack}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500 hover:text-slate-950"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>加轨</span>
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-2.5">
            {project.tracks.map((tr) => {
              const isSelected = tr.id === activeTrack?.id;
              const inst = INSTRUMENT_MAP[tr.instrument];
              const isSoundingNow = (playback.activeNotesByTrack[tr.id]?.length ?? 0) > 0;

              return (
                <div
                  key={tr.id}
                  onClick={() => setSelectedTrackId(tr.id)}
                  className={`group relative cursor-pointer rounded-xl border p-2.5 transition ${
                    isSelected
                      ? 'border-amber-400/70 bg-[#172033] shadow-lg shadow-black/30'
                      : 'border-slate-800/90 bg-[#121826] hover:border-slate-700'
                  }`}
                >
                  {/* Left Accent Strip */}
                  <div
                    className={`absolute top-2 bottom-2 left-0 w-1 rounded-r-full transition-all ${
                      isSoundingNow ? 'scale-y-105 brightness-150' : ''
                    }`}
                    style={{ backgroundColor: tr.color }}
                  />

                  <div className="pl-2">
                    {/* Track Name & Delete */}
                    <div className="flex items-center justify-between gap-1">
                      <input
                        type="text"
                        value={tr.name}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateTrack(tr.id, { name: e.target.value })}
                        className="min-w-0 flex-1 truncate rounded bg-transparent px-1 py-0.5 text-xs font-semibold text-slate-100 outline-none focus:bg-slate-900"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(tr.id);
                        }}
                        className="rounded p-1 text-slate-500 opacity-0 transition hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100"
                        title="删除该轨"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Instrument Picker Trigger */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTrackId(tr.id);
                        setPickerTrackId(tr.id);
                      }}
                      className="mt-1.5 flex w-full items-center justify-between rounded-lg border border-slate-700/80 bg-[#0c1019] px-2 py-1 text-[11px] text-slate-200 transition hover:border-amber-400/60 hover:text-amber-200"
                      title="点击切换 19 种模拟乐器音色"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: inst?.accentColor ?? tr.color }}
                        />
                        <span className="truncate font-medium">{inst?.name ?? tr.instrument}</span>
                      </span>
                      <span className="ml-1 shrink-0 text-[10px] text-amber-400/90">换音色</span>
                    </button>

                    {/* Mixer Row: Mute, Solo, Volume, Notes Count */}
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUpdateTrack(tr.id, { muted: !tr.muted });
                        }}
                        className={`h-5 w-5 rounded text-[10px] font-bold transition ${
                          tr.muted
                            ? 'bg-rose-500 text-white'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-100'
                        }`}
                        title="静音 (Mute)"
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUpdateTrack(tr.id, { solo: !tr.solo });
                        }}
                        className={`h-5 w-5 rounded text-[10px] font-bold transition ${
                          tr.solo
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-400 hover:text-slate-100'
                        }`}
                        title="独奏 (Solo)"
                      >
                        S
                      </button>

                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={tr.volume}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateTrack(tr.id, { volume: Number(e.target.value) })}
                        className="h-1 flex-1 accent-amber-400"
                        title={`音量 ${Math.round(tr.volume * 100)}%`}
                      />

                      <span className="min-w-[34px] text-right font-mono-num text-[10px] text-slate-400">
                        {tr.notes.length}音
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Master Volume Footer */}
          <div className="border-t border-slate-800/80 bg-[#0b0f18] px-3 py-2 text-xs">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                {masterVol <= 0.01 ? (
                  <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                )}
                <span>主输出音量</span>
              </span>
              <span className="font-mono-num text-slate-300">{Math.round(masterVol * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1.1}
              step={0.02}
              value={masterVol}
              onChange={(e) => setMasterVol(Number(e.target.value))}
              className="mt-1.5 w-full accent-amber-400"
            />
          </div>
        </aside>

        {/* Center Main Stage: View Tabs + Active Notation View */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* View Tabs + Song Scrubber */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0f1420] px-3 py-1.5">
            <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0a0e17] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('pianoroll')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                  activeTab === 'pianoroll'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>钢琴卷帘窗</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('jianpu')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                  activeTab === 'jianpu'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <span className="font-music-serif text-sm font-bold leading-none">123</span>
                <span>简谱视图</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('staff')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1 font-medium transition ${
                  activeTab === 'staff'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <span className="font-serif text-base leading-none">𝄞</span>
                <span>五线谱视图</span>
              </button>
            </div>

            {/* Global Playback Scrubber */}
            <div className="flex flex-1 items-center gap-2.5 max-w-md">
              <input
                type="range"
                min={0}
                max={Math.max(4, totalBeats)}
                step={0.25}
                value={Math.min(totalBeats, playback.currentBeat)}
                onChange={(e) => audioEngine.seek(Number(e.target.value))}
                className="h-1.5 flex-1 cursor-pointer accent-amber-400"
                title="拖动播放进度条"
              />
              <span className="shrink-0 font-mono-num text-[11px] text-slate-400">
                {Math.floor(playback.currentBeat)}/{totalBeats} 拍
              </span>
            </div>
          </div>

          {/* Active Notation Surface */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {activeTab === 'pianoroll' && (
              <PianoRollView
                project={project}
                selectedTrackId={activeTrack?.id ?? ''}
                currentBeat={playback.currentBeat}
                isPlaying={playback.isPlaying}
                onUpdateTrackNotes={handleUpdateTrackNotes}
                onSeek={(beat) => audioEngine.seek(beat)}
              />
            )}
            {activeTab === 'jianpu' && (
              <JianpuView
                project={project}
                selectedTrackId={activeTrack?.id ?? ''}
                currentBeat={playback.currentBeat}
                isPlaying={playback.isPlaying}
                onSelectTrack={setSelectedTrackId}
                onSeek={(beat) => audioEngine.seek(beat)}
              />
            )}
            {activeTab === 'staff' && (
              <StaffView
                project={project}
                selectedTrackId={activeTrack?.id ?? ''}
                currentBeat={playback.currentBeat}
                isPlaying={playback.isPlaying}
                onSelectTrack={setSelectedTrackId}
                onSeek={(beat) => audioEngine.seek(beat)}
              />
            )}
          </div>
        </main>
      </div>

      {/* ===== Bottom Interactive Virtual Instrument Deck ===== */}
      <VirtualInstrumentDeck
        track={activeTrack}
        keySignature={project.keySignature}
        activePlaybackMidis={activeDeckMidis}
        isRecording={isRecording}
        onToggleRecord={handleToggleRecord}
        onRecordLiveNote={handleRecordLiveNote}
      />

      {/* ===== Modals ===== */}
      <InstrumentPickerModal
        open={Boolean(pickerTrack)}
        currentInstrument={pickerTrack?.instrument ?? 'grand_piano'}
        onSelect={(instrument) => {
          if (!pickerTrack) return;
          handleUpdateTrack(pickerTrack.id, { instrument }, true);
          showToast(`已将「${pickerTrack.name}」切换为 ${INSTRUMENT_MAP[instrument].name}`);
        }}
        onClose={() => setPickerTrackId(null)}
      />

      <AudioTranscriberModal
        open={transcriberOpen}
        onClose={() => setTranscriberOpen(false)}
        onImportProject={(imported) => {
          loadProject(imported, `已载入「${imported.title}」（${imported.tracks.length} 轨道），点击播放试听！`);
        }}
      />

      {/* Floating Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed right-5 bottom-6 z-50 rounded-xl border border-amber-400/40 bg-[#151d2e]/95 px-4 py-2.5 text-xs font-medium text-amber-100 shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}

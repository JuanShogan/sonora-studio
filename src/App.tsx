import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  Download,
  FileJson,
  FileMusic,
  FolderOpen,
  Loader2,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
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

type ChassisTheme = 'carbon' | 'braun' | 'oscillo';
const THEME_KEY = 'shogan_theme_v2';
const THEME_META: Record<ChassisTheme, { label: string; next: ChassisTheme }> = {
  carbon: { label: '碳黑', next: 'braun' },
  braun: { label: '博朗', next: 'oscillo' },
  oscillo: { label: '示波', next: 'carbon' },
};

const TRACK_COLORS = ['#ff4f00', '#3d9b85', '#d4a359', '#6588ad', '#c9544d', '#8e76b8', '#9c7853', '#529968'];

function getInitialTheme(): ChassisTheme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'carbon' || saved === 'braun' || saved === 'oscillo') return saved;
  } catch {
    // ignore
  }
  return 'carbon';
}

export default function App() {
  const [theme, setTheme] = useState<ChassisTheme>(getInitialTheme);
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

  const [pickerTrackId, setPickerTrackId] = useState<string | null>(null);
  const [transcriberOpen, setTranscriberOpen] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [isExportingWav, setIsExportingWav] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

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

  useEffect(() => audioEngine.subscribe(setPlayback), []);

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
      showToast('至少保留 1 条音轨');
      return;
    }
    const remaining = project.tracks.filter((t) => t.id !== trackId);
    mutateProject((prev) => ({ ...prev, tracks: remaining }));
    if (selectedTrackId === trackId) setSelectedTrackId(remaining[0]?.id ?? '');
  };

  const handleToggleRecord = () => {
    if (!isRecording) {
      setIsRecording(true);
      if (!playback.isPlaying) {
        setMetronome(true);
        audioEngine.setMetronome(true);
        audioEngine.play();
      }
      showToast('录谱已就绪 · 按琴键实时写入当前轨');
    } else {
      setIsRecording(false);
      showToast('已停止录谱');
    }
  };

  const handleRecordLiveNote = useCallback(
    (midi: number, durationBeats = 0.5) => {
      if (!activeTrack) return;
      const snappedBeat = Math.max(0, Math.round(audioEngine.getCurrentBeat() * 4) / 4);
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
    showToast('已导出 MIDI 文件');
  };

  const handleExportWav = async () => {
    setIsExportingWav(true);
    setExportMenuOpen(false);
    showToast('正在离线渲染立体声 WAV...');
    try {
      const wavBlob = await audioEngine.renderProjectToWav(project);
      triggerBlobDownload(wavBlob, `${project.title || 'sonora-mix'}.wav`);
      showToast('WAV 音频已导出');
    } catch (err) {
      showToast(`渲染失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${project.title || 'sonora-project'}.sonora.json`);
    showToast('已保存工程文件');
  };

  const handleImportJson = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as ScoreProject;
      if (!parsed || !Array.isArray(parsed.tracks)) throw new Error('格式无效');
      loadProject(parsed, `已打开「${parsed.title}」`);
    } catch (err) {
      showToast(`读取失败：${err instanceof Error ? err.message : 'JSON 无效'}`);
    }
  };

  const handleCreateBlank = () => {
    loadProject(
      {
        id: createId('proj'),
        title: '未命名草稿',
        subtitle: '',
        bpm: 108,
        timeSignature: { numerator: 4, denominator: 4 },
        keySignature: { tonic: 0, mode: 'major' },
        tracks: [
          {
            id: createId('trk'),
            name: '音乐会三角钢琴',
            instrument: 'grand_piano',
            color: '#ff4f00',
            volume: 0.86,
            pan: 0,
            muted: false,
            solo: false,
            transpose: 0,
            notes: [],
          },
        ],
      },
      '已新建空白工程'
    );
  };

  const pickerTrack = pickerTrackId ? project.tracks.find((t) => t.id === pickerTrackId) : null;
  const currentKeyValue = `${project.keySignature.tonic}:${project.keySignature.mode}`;
  const activeDeckMidis = activeTrack ? playback.activeNotesByTrack[activeTrack.id] ?? [] : [];
  const isSubpath = typeof window !== 'undefined' && window.location.pathname.includes('/sonora-studio');

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--bg)] text-[color:var(--ink)]">
      {/* ===== Top Hardware Console Header ===== */}
      <header className="z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--line)] bg-[var(--surface)] px-3 py-2">
        {/* Left: Brand Mark & Inline Title */}
        <div className="flex items-center gap-2.5">
          {isSubpath && (
            <a
              href="../"
              className="hw-btn h-7 px-2 text-[11px] text-[color:var(--muted)]"
              title="返回 SHOGAN LAB 精密造物所"
            >
              <span>←</span>
              <span className="hidden sm:inline">SHOGAN LAB</span>
            </a>
          )}

          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[var(--accent)]" />
            <span className="font-mono-num text-xs font-bold tracking-[0.14em] uppercase">
              SONORA
            </span>
            <span className="hidden font-mono-num text-[10px] text-[color:var(--dim)] xl:inline">
              // 03
            </span>
          </div>

          <span className="hidden h-4 w-px bg-[var(--line-strong)] md:block" />

          <input
            type="text"
            value={project.title}
            onChange={(e) => mutateProject((p) => ({ ...p, title: e.target.value }), false)}
            className="hidden w-44 truncate rounded-[3px] border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-[color:var(--ink)] outline-none hover:border-[color:var(--line-strong)] focus:border-[color:var(--accent)] focus:bg-[var(--well)] md:block lg:w-56"
            title="点击修改曲名"
          />
        </div>

        {/* Center: Hardware Transport + Recessed OLED Console */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => (playback.isPlaying ? audioEngine.pause() : audioEngine.play())}
              className={`hw-btn h-8 w-9 ${
                playback.isPlaying ? '!border-[color:var(--accent)] !bg-[var(--accent)] !text-[color:var(--accent-ink)]' : ''
              }`}
              title="播放 / 暂停 (Space)"
            >
              {playback.isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current pl-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => audioEngine.stop()}
              className="hw-btn h-8 w-8"
              title="停止并回到第 1 小节"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              className="hw-btn relative h-8 px-2"
              title="循环播放"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: loop ? 'var(--accent)' : 'var(--dim)' }}
              />
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMetronome((v) => !v)}
              className="hw-btn h-8 px-2 text-[11px]"
              title="节拍器"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: metronome ? 'var(--ok)' : 'var(--dim)' }}
              />
              <span>节拍</span>
            </button>
          </div>

          {/* Recessed OLED Telemetry Strip */}
          <div className="hw-oled flex h-8 items-center gap-2.5 px-2.5 text-xs">
            <span className="font-mono-num min-w-[58px] text-[12px] font-semibold tracking-wider text-[color:var(--oled-ink)]">
              {formatBeatPosition(playback.currentBeat, project.timeSignature.numerator || 4)}
            </span>

            <span className="hidden h-3.5 w-px bg-white/15 lg:block" />
            <div className="hidden lg:block">
              <SpectrumVisualizer active={playback.isPlaying} />
            </div>

            <span className="h-3.5 w-px bg-white/15" />

            <label className="flex items-center gap-1" title="演奏速度 (BPM)">
              <input
                type="number"
                min={45}
                max={220}
                value={project.bpm}
                onChange={(e) => {
                  const val = Math.max(45, Math.min(220, Number(e.target.value) || 100));
                  mutateProject((p) => ({ ...p, bpm: val }), false);
                }}
                className="font-mono-num w-14 rounded-[2px] bg-white/8 px-1 py-0.5 text-center text-[11px] font-semibold text-[#ff6b26] outline-none focus:ring-1 focus:ring-[#ff4f00]"
              />
              <span className="font-mono-num text-[9px] tracking-wider text-white/45">BPM</span>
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
              className="rounded-[2px] bg-white/8 px-1.5 py-0.5 text-[11px] text-[#f2f1ed] outline-none"
              title="调号"
            >
              {KEY_OPTIONS.map((k) => (
                <option key={`${k.tonic}:${k.mode}`} value={`${k.tonic}:${k.mode}`} className="bg-[#131518] text-[#f2f1ed]">
                  {k.label} ({k.jianpuLabel})
                </option>
              ))}
            </select>

            <select
              value={`${project.timeSignature.numerator}/${project.timeSignature.denominator}`}
              onChange={(e) => {
                const [n, d] = e.target.value.split('/').map(Number);
                mutateProject((p) => ({ ...p, timeSignature: { numerator: n, denominator: d } }));
              }}
              className="font-mono-num rounded-[2px] bg-white/8 px-1 py-0.5 text-[11px] text-[#f2f1ed] outline-none"
              title="拍号"
            >
              <option value="4/4" className="bg-[#131518] text-[#f2f1ed]">4/4</option>
              <option value="3/4" className="bg-[#131518] text-[#f2f1ed]">3/4</option>
              <option value="6/8" className="bg-[#131518] text-[#f2f1ed]">6/8</option>
              <option value="2/4" className="bg-[#131518] text-[#f2f1ed]">2/4</option>
            </select>
          </div>
        </div>

        {/* Right: Actions & Chassis Skin Switch */}
        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="hw-btn h-8 w-8"
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="hw-btn h-8 w-8"
              title="重做 (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTheme((cur) => THEME_META[cur].next)}
            className="hw-btn h-8 px-2.5 text-[11px]"
            title="切换工业机壳皮肤（与 SHOGAN LAB 同步）"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
            <span>{THEME_META[theme].label}</span>
          </button>

          {/* Preset Library */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setPresetMenuOpen((v) => !v);
                setExportMenuOpen(false);
              }}
              className="hw-btn h-8 px-2.5"
            >
              <BookOpen className="h-3.5 w-3.5 text-[color:var(--muted)]" />
              <span>曲库</span>
            </button>

            {presetMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-72 border border-[color:var(--line-strong)] bg-[var(--surface)] py-1 shadow-xl rounded-[4px]">
                <div className="border-b border-[color:var(--line)] px-3 py-1.5 font-mono-num text-[10px] tracking-widest text-[color:var(--dim)] uppercase">
                  PRESET SCORES // 05
                </div>
                {PRESET_SCORES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      loadProject(cloneProject(preset), `已载入「${preset.title}」`);
                      setPresetMenuOpen(false);
                    }}
                    className={`flex w-full flex-col border-b border-[color:var(--line)] px-3 py-2 text-left transition last:border-b-0 hover:bg-[var(--surface-2)] ${
                      project.id === preset.id ? 'border-l-2 border-l-[color:var(--accent)] bg-[var(--surface-2)]' : ''
                    }`}
                  >
                    <span className="text-xs font-semibold text-[color:var(--ink)]">{preset.title}</span>
                    <span className="mt-0.5 text-[10px] text-[color:var(--muted)]">{preset.subtitle}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    handleCreateBlank();
                    setPresetMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 border-t border-[color:var(--line-strong)] px-3 py-2 text-left text-xs font-medium text-[color:var(--accent)] hover:bg-[var(--surface-2)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建空白工程</span>
                </button>
              </div>
            )}
          </div>

          {/* Export */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setExportMenuOpen((v) => !v);
                setPresetMenuOpen(false);
              }}
              disabled={isExportingWav}
              className="hw-btn h-8 px-2.5"
            >
              {isExportingWav ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--accent)]" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[color:var(--muted)]" />
              )}
              <span>导出</span>
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 rounded-[4px] border border-[color:var(--line-strong)] bg-[var(--surface)] py-1 text-xs shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    handleExportMidi();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[color:var(--ink)] hover:bg-[var(--surface-2)]"
                >
                  <FileMusic className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                  <span>导出 MIDI (.mid)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWav()}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[color:var(--ink)] hover:bg-[var(--surface-2)]"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                  <span>渲染音频 (.wav)</span>
                </button>
                <div className="my-1 border-t border-[color:var(--line)]" />
                <button
                  type="button"
                  onClick={() => {
                    handleExportJson();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[color:var(--ink)] hover:bg-[var(--surface-2)]"
                >
                  <FileJson className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                  <span>保存工程 (.json)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    jsonInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[color:var(--ink)] hover:bg-[var(--surface-2)]"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[color:var(--muted)]" />
                  <span>打开工程 (.json)</span>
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

          {/* Primary Signal-Orange Key: Audio Transcribe */}
          <button
            type="button"
            onClick={() => setTranscriberOpen(true)}
            className="hw-btn-accent flex h-8 items-center gap-1.5 px-3"
          >
            <AudioLines className="h-3.5 w-3.5" />
            <span>音频扒谱</span>
          </button>
        </div>
      </header>

      {/* ===== Main Studio Workspace (Console Channels + Score Canvas) ===== */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Mixing Console Channel Strips */}
        <aside className="flex w-[248px] shrink-0 flex-col border-r border-[color:var(--line)] bg-[var(--surface)]">
          <div className="flex items-center justify-between border-b border-[color:var(--line)] px-3 py-2">
            <span className="font-mono-num text-[10px] font-semibold tracking-[0.14em] text-[color:var(--muted)] uppercase">
              CHANNELS // {String(project.tracks.length).padStart(2, '0')}
            </span>
            <button
              type="button"
              onClick={handleAddTrack}
              className="hw-btn h-6 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" />
              <span>加轨</span>
            </button>
          </div>

          <div className="flex-1 divide-y divide-[color:var(--line)] overflow-y-auto">
            {project.tracks.map((tr, idx) => {
              const isSelected = tr.id === activeTrack?.id;
              const inst = INSTRUMENT_MAP[tr.instrument];
              const isSoundingNow = (playback.activeNotesByTrack[tr.id]?.length ?? 0) > 0;

              return (
                <div
                  key={tr.id}
                  onClick={() => setSelectedTrackId(tr.id)}
                  className={`group relative cursor-pointer px-3 py-2.5 transition-colors ${
                    isSelected ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]/60'
                  }`}
                >
                  {/* Sharp 3px Channel Color Bar */}
                  <div
                    className="absolute top-0 bottom-0 left-0 w-[3px]"
                    style={{
                      backgroundColor: tr.color,
                      opacity: isSelected || isSoundingNow ? 1 : 0.45,
                    }}
                  />

                  <div className="pl-1">
                    {/* Row 1: Channel Number + Name + Delete */}
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-num text-[10px] text-[color:var(--dim)]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full transition-opacity"
                        style={{
                          backgroundColor: isSoundingNow ? 'var(--ok)' : 'transparent',
                          border: isSoundingNow ? 'none' : '1px solid var(--line-strong)',
                        }}
                      />
                      <input
                        type="text"
                        value={tr.name}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => handleUpdateTrack(tr.id, { name: e.target.value })}
                        className="min-w-0 flex-1 truncate rounded-[2px] bg-transparent px-1 py-0.5 text-xs font-semibold text-[color:var(--ink)] outline-none focus:bg-[var(--well)]"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTrack(tr.id);
                        }}
                        className="rounded-[2px] p-1 text-[color:var(--dim)] opacity-0 transition hover:text-[color:var(--danger)] group-hover:opacity-100"
                        title="删除音轨"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>

                    {/* Row 2: Instrument Selector */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTrackId(tr.id);
                        setPickerTrackId(tr.id);
                      }}
                      className="mt-1.5 flex w-full items-center justify-between rounded-[3px] border border-[color:var(--line)] bg-[var(--bg)] px-2 py-1 text-[11px] text-[color:var(--ink)] transition hover:border-[color:var(--line-strong)]"
                      title="切换模拟乐器音色"
                    >
                      <span className="truncate font-medium">{inst?.name ?? tr.instrument}</span>
                      <span className="ml-2 shrink-0 font-mono-num text-[10px] text-[color:var(--accent)]">
                        音色 ›
                      </span>
                    </button>

                    {/* Row 3: M / S Hardware Switches + Fader + Count */}
                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleUpdateTrack(tr.id, { muted: !tr.muted });
                        }}
                        className={`h-5 w-5 rounded-[2px] border font-mono-num text-[10px] font-bold transition ${
                          tr.muted
                            ? 'border-[color:var(--danger)] bg-[var(--danger)] text-white'
                            : 'border-[color:var(--line-strong)] bg-[var(--bg)] text-[color:var(--muted)] hover:text-[color:var(--ink)]'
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
                        className={`h-5 w-5 rounded-[2px] border font-mono-num text-[10px] font-bold transition ${
                          tr.solo
                            ? 'border-[color:var(--accent)] bg-[var(--accent)] text-[color:var(--accent-ink)]'
                            : 'border-[color:var(--line-strong)] bg-[var(--bg)] text-[color:var(--muted)] hover:text-[color:var(--ink)]'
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
                        className="hw-fader flex-1"
                        title={`音量 ${Math.round(tr.volume * 100)}%`}
                      />

                      <span className="font-mono-num min-w-[28px] text-right text-[10px] text-[color:var(--dim)]">
                        {tr.notes.length}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Master Output Fader */}
          <div className="border-t border-[color:var(--line)] bg-[var(--bg)] px-3 py-2">
            <div className="flex items-center justify-between text-[10px] text-[color:var(--muted)]">
              <span className="flex items-center gap-1.5 font-mono-num uppercase tracking-wider">
                {masterVol <= 0.01 ? (
                  <VolumeX className="h-3.5 w-3.5 text-[color:var(--danger)]" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[color:var(--accent)]" />
                )}
                <span>MASTER</span>
              </span>
              <span className="font-mono-num text-[color:var(--ink)]">{Math.round(masterVol * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1.1}
              step={0.02}
              value={masterVol}
              onChange={(e) => setMasterVol(Number(e.target.value))}
              className="hw-fader mt-1 w-full"
            />
          </div>
        </aside>

        {/* Center Main Stage */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
          {/* Architectural Underline Tabs + Scrubber */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--line)] bg-[var(--surface)] px-3">
            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  { id: 'pianoroll', label: '钢琴卷帘', code: '01' },
                  { id: 'jianpu', label: '简谱', code: '02' },
                  { id: 'staff', label: '五线谱', code: '03' },
                ] as { id: ScoreViewTab; label: string; code: string }[]
              ).map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium transition-colors ${
                      isActive ? 'text-[color:var(--ink)]' : 'text-[color:var(--muted)] hover:text-[color:var(--ink)]'
                    }`}
                  >
                    <span className="font-mono-num text-[10px] text-[color:var(--dim)]">{tab.code}</span>
                    <span>{tab.label}</span>
                    {isActive && (
                      <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[var(--accent)]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex max-w-sm flex-1 items-center gap-2.5 py-1">
              <input
                type="range"
                min={0}
                max={Math.max(4, totalBeats)}
                step={0.25}
                value={Math.min(totalBeats, playback.currentBeat)}
                onChange={(e) => audioEngine.seek(Number(e.target.value))}
                className="hw-fader flex-1"
                title="定位播放进度"
              />
              <span className="font-mono-num shrink-0 text-[10px] text-[color:var(--muted)]">
                {Math.floor(playback.currentBeat)} / {totalBeats}
              </span>
            </div>
          </div>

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

      {/* Bottom Interactive Instrument Deck */}
      <VirtualInstrumentDeck
        track={activeTrack}
        keySignature={project.keySignature}
        activePlaybackMidis={activeDeckMidis}
        isRecording={isRecording}
        onToggleRecord={handleToggleRecord}
        onRecordLiveNote={handleRecordLiveNote}
      />

      {/* Modals */}
      <InstrumentPickerModal
        open={Boolean(pickerTrack)}
        currentInstrument={pickerTrack?.instrument ?? 'grand_piano'}
        onSelect={(instrument) => {
          if (!pickerTrack) return;
          handleUpdateTrack(pickerTrack.id, { instrument }, true);
          showToast(`${pickerTrack.name} → ${INSTRUMENT_MAP[instrument].name}`);
        }}
        onClose={() => setPickerTrackId(null)}
      />

      <AudioTranscriberModal
        open={transcriberOpen}
        onClose={() => setTranscriberOpen(false)}
        onImportProject={(imported) => {
          loadProject(imported, `已载入扒谱结果（${imported.tracks.length} 轨）`);
        }}
      />

      {/* Minimal Technical Toast */}
      {toast && (
        <div className="pointer-events-none fixed right-4 bottom-5 z-50 flex items-center gap-2 rounded-[4px] border border-[color:var(--line-strong)] bg-[var(--oled)] px-3.5 py-2 text-xs font-medium text-[color:var(--oled-ink)] shadow-xl">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

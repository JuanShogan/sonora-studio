import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  BookOpen,
  Download,
  FileAudio,
  FileCode2,
  FileJson,
  FileMusic,
  FolderOpen,
  Loader2,
  Maximize2,
  Mic,
  Pause,
  Play,
  Plus,
  Redo2,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
  Wand2,
} from 'lucide-react';
import {
  createAudioClipTrack,
  isAudioTrack,
  projectEndBeat,
  registerAudioClipBuffer,
} from './audio/audioClip';
import { audioEngine, PlaybackStateSnapshot } from './audio/audioEngine';
import { AudioTranscriberModal } from './components/AudioTranscriberModal';
import { ChordStrip } from './components/ChordStrip';
import { InstrumentPickerModal } from './components/InstrumentPickerModal';
import { JianpuView } from './components/JianpuView';
import { LiveInstrumentStage, MiniMeterBars } from './components/LiveInstrumentStage';
import { PianoRollView } from './components/PianoRollView';
import { SpectrumVisualizer } from './components/SpectrumVisualizer';
import { StaffView } from './components/StaffView';
import { TabView } from './components/TabView';
import { VirtualInstrumentDeck } from './components/VirtualInstrumentDeck';
import { INSTRUMENT_MAP, INSTRUMENTS } from './data/instruments';
import { useViewportMode } from './hooks/useViewportMode';
import { cloneProject, PRESET_SCORES } from './data/presets';
import { InstrumentId, NoteEvent, ScoreProject, ScoreViewTab, Track } from './types/music';
import { analyzeProjectChords } from './utils/chordAnalysis';
import { summarizeLiveInstruments } from './utils/liveInstruments';
import { exportScoreToMidi } from './utils/midiCodec';
import { exportScoreToMusicXml } from './utils/musicXml';
import {
  beatsPerMeasure,
  createId,
  formatBeatPosition,
  getKeyInfo,
  getScoreTotalBeats,
  KEY_OPTIONS,
  midiToNoteName,
} from './utils/musicTheory';
import { triggerBlobDownload } from './utils/wavEncoder';

const TRACK_COLORS = ['#111111', '#16a34a', '#3f3f46', '#0f766e', '#52525b', '#27272a', '#15803d', '#71717a'];

const VIEW_TAB_ITEMS: { id: ScoreViewTab; label: string }[] = [
  { id: 'pianoroll', label: '钢琴卷帘' },
  { id: 'jianpu', label: '简谱' },
  { id: 'staff', label: '五线谱' },
  { id: 'tab', label: '六线谱' },
];

function BrandSparkleIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2C13.2 8.2 15.8 10.8 22 12C15.8 13.2 13.2 15.8 12 22C10.8 15.8 8.2 13.2 2 12C8.2 10.8 10.8 8.2 12 2Z" />
    </svg>
  );
}

export default function App() {
  const [project, setProject] = useState<ScoreProject>(() => cloneProject(PRESET_SCORES[0]));
  const [undoStack, setUndoStack] = useState<ScoreProject[]>([]);
  const [redoStack, setRedoStack] = useState<ScoreProject[]>([]);

  const [selectedTrackId, setSelectedTrackId] = useState<string>(() => PRESET_SCORES[0].tracks[0].id);
  const [activeTab, setActiveTab] = useState<ScoreViewTab>('pianoroll');
  const [rightPanelTab, setRightPanelTab] = useState<'mixer' | 'copilot'>('mixer');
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
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const viewportMode = useViewportMode();
  const isCompact = viewportMode === 'compact';

  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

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

  useEffect(() => {
    if (!isCompact) setMobilePanelOpen(false);
  }, [isCompact]);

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
    () => projectEndBeat(project, getScoreTotalBeats(project.tracks, project.timeSignature.numerator || 4)),
    [project]
  );

  const liveInstrumentSummary = useMemo(
    () => summarizeLiveInstruments(project, playback.currentBeat, playback.isPlaying),
    [project, playback.currentBeat, playback.isPlaying]
  );

  const liveStateByTrackId = useMemo(
    () => new Map(liveInstrumentSummary.tracks.map((s) => [s.trackId, s])),
    [liveInstrumentSummary.tracks]
  );

  const totalNotes = useMemo(
    () => project.tracks.reduce((sum, t) => sum + t.notes.length, 0),
    [project.tracks]
  );

  const measureBeats = beatsPerMeasure(project.timeSignature);

  const chordSegments = useMemo(
    () =>
      analyzeProjectChords(project, {
        beatsPerMeasure: measureBeats,
        totalBeats: Math.max(totalBeats, measureBeats),
      }),
    [project, totalBeats, measureBeats]
  );

  const selectedNote = useMemo(() => {
    if (!selectedNoteId) return null;
    for (const t of project.tracks) {
      const n = t.notes.find((x) => x.id === selectedNoteId);
      if (n) return { track: t, note: n };
    }
    return null;
  }, [project.tracks, selectedNoteId]);

  const patchSelectedNote = useCallback(
    (patch: Partial<NoteEvent>) => {
      if (!selectedNoteId) return;
      mutateProject((p) => ({
        ...p,
        tracks: p.tracks.map((t) => ({
          ...t,
          notes: t.notes.map((n) => (n.id === selectedNoteId ? { ...n, ...patch } : n)),
        })),
      }));
    },
    [mutateProject, selectedNoteId]
  );

  const deleteSelectedNote = useCallback(() => {
    if (!selectedNoteId) return;
    mutateProject((p) => ({
      ...p,
      tracks: p.tracks.map((t) => ({
        ...t,
        notes: t.notes.filter((n) => n.id !== selectedNoteId),
      })),
    }));
    setSelectedNoteId(null);
    showToast('已删除音符');
  }, [mutateProject, selectedNoteId, showToast]);

  useEffect(() => {
    if (!selectedNote) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return;
      const note = selectedNote.note;
      if (e.key === 'Escape') {
        setSelectedNoteId(null);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        patchSelectedNote({ midi: Math.min(127, note.midi + (e.shiftKey ? 12 : 1)) });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        patchSelectedNote({ midi: Math.max(0, note.midi - (e.shiftKey ? 12 : 1)) });
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        deleteSelectedNote();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNote, patchSelectedNote, deleteSelectedNote]);

  const progressPct = Math.min(100, Math.max(0, (playback.currentBeat / Math.max(1, totalBeats)) * 100));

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
      showToast('至少保留 1 条乐器轨');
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
      showToast('已开启实时录谱，弹奏音符将同步写入当前轨道');
    } else {
      setIsRecording(false);
      showToast('已停止实时录谱');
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
    showToast('已导出标准 MIDI (.mid)');
  };

  const handleExportMusicXml = () => {
    const xml = exportScoreToMusicXml(project);
    const blob = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' });
    triggerBlobDownload(blob, `${project.title || 'sonora-score'}.musicxml`);
    showToast('已导出 MusicXML（MuseScore / Finale 可直接打开）');
  };

  const handleExportWav = async () => {
    setIsExportingWav(true);
    setExportMenuOpen(false);
    showToast('正在离线渲染立体声 WAV...');
    try {
      const wavBlob = await audioEngine.renderProjectToWav(project);
      triggerBlobDownload(wavBlob, `${project.title || 'sonora-mix'}.wav`);
      showToast('立体声 WAV 已导出');
    } catch (err) {
      showToast(`渲染失败：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setIsExportingWav(false);
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    triggerBlobDownload(blob, `${project.title || 'sonora-project'}.sonora.json`);
    showToast('已保存工程文件 (.json)');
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
        title: '未命名作品',
        subtitle: '',
        bpm: 108,
        timeSignature: { numerator: 4, denominator: 4 },
        keySignature: { tonic: 0, mode: 'major' },
        tracks: [
          {
            id: createId('trk'),
            name: '音乐会三角钢琴',
            instrument: 'grand_piano',
            color: '#111111',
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
  const keyInfo = getKeyInfo(project.keySignature);
  const activeDeckMidis = activeTrack ? playback.activeNotesByTrack[activeTrack.id] ?? [] : [];
  const isSubpath = typeof window !== 'undefined' && window.location.pathname.includes('/sonora-studio');

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#f5f6f6] text-[#0a0a0a]">
      {/* ═══════════ Top Bar Only Navigation (Synetica Style) ═══════════ */}
      <header className="z-30 flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-2">
        {/* Left: Electric Mint Pill Logo + Top Nav Links */}
        <div className="flex items-center gap-3 lg:gap-5">
          <div className="flex items-center gap-2">
            {isSubpath && (
              <a
                href="../"
                className="syn-squircle flex h-8 items-center gap-1 px-2.5 text-xs font-medium text-[#4b4d52] hover:text-black"
                title="返回 SHOGAN LAB"
              >
                <span>←</span>
                <span className="hidden sm:inline">LAB</span>
              </a>
            )}
            <div
              className="syn-brand-pill flex h-8 w-12 items-center justify-center rounded-full text-black"
              title="Sonora Studio 声律工坊"
            >
              <BrandSparkleIcon className="h-4 w-4" />
            </div>
          </div>

          {/* Primary Pill Navigation */}
          <nav className="flex items-center gap-1 text-xs" aria-label="视图切换">
            {(
              [
                { id: 'pianoroll', label: '钢琴卷帘' },
                { id: 'jianpu', label: '简谱视图' },
                { id: 'staff', label: '五线谱' },
                { id: 'tab', label: '六线谱' },
              ] as { id: ScoreViewTab; label: string }[]
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-8 rounded-full px-3.5 text-xs font-medium transition ${
                    active
                      ? 'bg-black text-white shadow-sm'
                      : 'text-[#5c5f66] hover:bg-black/5 hover:text-black'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setPickerTrackId(activeTrack?.id ?? null)}
              className="hidden h-8 rounded-full px-3 text-xs font-medium text-[#5c5f66] transition hover:bg-black/5 hover:text-black md:inline-flex md:items-center"
            >
              音色库 ({INSTRUMENTS.length})
            </button>
          </nav>
        </div>

        {/* Right: Recessed Transport Search-Style Capsule + Utility Squircles */}
        <div className="flex items-center gap-2">
          {/* Recessed Transport & Title Pill */}
          <div className="flex h-9 items-center gap-1.5 rounded-full bg-[#ececec] p-1 pr-3">
            <button
              type="button"
              onClick={() => (playback.isPlaying ? audioEngine.pause() : audioEngine.play())}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black text-white transition hover:bg-[#242428] active:scale-95"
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
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#4b4d52] transition hover:bg-white hover:text-black"
              title="停止并回到开头"
            >
              <Square className="h-3 w-3 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => setLoop((v) => !v)}
              className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition ${
                loop ? 'bg-white text-black shadow-xs' : 'text-[#73767d] hover:text-black'
              }`}
              title="循环播放"
            >
              <Repeat className="h-3.5 w-3.5" />
              {loop && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[#76fb91]" />}
            </button>

            <button
              type="button"
              onClick={() => setMetronome((v) => !v)}
              className={`hidden h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition sm:flex ${
                metronome ? 'bg-white text-black shadow-xs' : 'text-[#73767d] hover:text-black'
              }`}
              title="节拍器"
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: metronome ? '#76fb91' : '#b4b7bd' }}
              />
              <span>节拍</span>
            </button>

            <span className="hidden h-4 w-px bg-[#d6d6d6] lg:block" />

            <input
              type="text"
              value={project.title}
              onChange={(e) => mutateProject((p) => ({ ...p, title: e.target.value }), false)}
              className="hidden w-36 truncate bg-transparent px-1 text-xs font-medium text-[#18181b] outline-none placeholder:text-[#8a8d93] lg:block xl:w-44"
              placeholder="曲目名称"
              title="点击修改曲目名称"
            />
          </div>

          {/* Utility Squircles */}
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="syn-squircle flex h-9 w-9 items-center justify-center"
              title="撤销 (Ctrl+Z)"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="syn-squircle flex h-9 w-9 items-center justify-center"
              title="重做 (Ctrl+Y)"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Preset Library Dropdown */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setPresetMenuOpen((v) => !v);
                setExportMenuOpen(false);
              }}
              className="syn-squircle flex h-9 items-center gap-1.5 px-3 text-xs font-medium"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#52525b]" />
              <span>曲库</span>
            </button>

            {presetMenuOpen && (
              <div className="absolute right-0 mt-2 w-72 overflow-hidden rounded-[16px] border border-[#e6e6e6] bg-white p-1.5 shadow-[var(--shadow-float)]">
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-[#8a8d93]">
                  内置多轨示范曲 ({PRESET_SCORES.length})
                </div>
                {PRESET_SCORES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      loadProject(cloneProject(preset), `已载入「${preset.title}」`);
                      setPresetMenuOpen(false);
                    }}
                    className={`flex w-full flex-col rounded-[11px] px-2.5 py-2 text-left transition ${
                      project.id === preset.id ? 'bg-[#e8ffed]' : 'hover:bg-[#f5f5f5]'
                    }`}
                  >
                    <span className="text-xs font-semibold text-black">{preset.title}</span>
                    <span className="mt-0.5 text-[10px] text-[#73767d]">{preset.subtitle}</span>
                  </button>
                ))}
                <div className="my-1 border-t border-[#efefef]" />
                <button
                  type="button"
                  onClick={() => {
                    handleCreateBlank();
                    setPresetMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-xs font-medium text-black hover:bg-[#f5f5f5]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建空白乐谱</span>
                </button>
              </div>
            )}
          </div>

          {/* Export Dropdown with Mint Dot */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setExportMenuOpen((v) => !v);
                setPresetMenuOpen(false);
              }}
              disabled={isExportingWav}
              className="syn-squircle relative flex h-9 items-center gap-1.5 px-3 text-xs font-medium"
            >
              {isExportingWav ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-black" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[#52525b]" />
              )}
              <span>导出</span>
              <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#76fb91]" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-2 w-48 overflow-hidden rounded-[16px] border border-[#e6e6e6] bg-white p-1.5 text-xs shadow-[var(--shadow-float)]">
                <button
                  type="button"
                  onClick={() => {
                    handleExportMidi();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-black hover:bg-[#f5f5f5]"
                >
                  <FileMusic className="h-3.5 w-3.5 text-[#52525b]" />
                  <span>导出 MIDI (.mid)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleExportMusicXml();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-black hover:bg-[#f5f5f5]"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-[#52525b]" />
                  <span>导出 MusicXML (.musicxml)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportWav()}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-black hover:bg-[#f5f5f5]"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[#52525b]" />
                  <span>渲染立体声 (.wav)</span>
                </button>
                <div className="my-1 border-t border-[#efefef]" />
                <button
                  type="button"
                  onClick={() => {
                    handleExportJson();
                    setExportMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-black hover:bg-[#f5f5f5]"
                >
                  <FileJson className="h-3.5 w-3.5 text-[#52525b]" />
                  <span>保存工程 (.json)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    jsonInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-black hover:bg-[#f5f5f5]"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[#52525b]" />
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

          {/* Primary Black Pill CTA */}
          <button
            type="button"
            onClick={() => setTranscriberOpen(true)}
            className="syn-pill-black flex h-9 items-center gap-1.5 px-4 text-xs"
          >
            <AudioLines className="h-3.5 w-3.5 text-[#76fb91]" />
            <span>音频扒谱</span>
          </button>
        </div>
      </header>

      {/* ═══════════ Compact Synetica Sub-Header + Stacked Frosted Mint Insight Strip ═══════════ */}
      <section className="flex shrink-0 flex-wrap items-center justify-between gap-3 px-4 pb-2.5">
        {/* Left Title & Carousel Dots */}
        <div className="flex items-end gap-4">
          <div>
            <div className="text-[11px] font-medium text-[#8a8d93]">
              Sonora Studio · {project.tracks.length} 轨道 · {totalNotes} 音符
            </div>
            <h1 className="font-display text-xl font-semibold tracking-tight text-black sm:text-2xl">
              {project.title}
            </h1>
          </div>
          {/* Minimal Synetica dash-dot view indicator */}
          <div className="mb-1.5 hidden items-center gap-1.5 sm:flex">
            {(['pianoroll', 'jianpu', 'staff', 'tab'] as ScoreViewTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`h-1 rounded-full transition-all ${
                  activeTab === tab ? 'w-5 bg-black' : 'w-1.5 bg-[#d0d0d0] hover:bg-[#8a8d93]'
                }`}
                aria-label={tab}
              />
            ))}
          </div>
        </div>

        {/* Center-Right: Stacked Frosted Mint Telemetry Card + Filter Pills */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Frosted Mint Insight Card (with layered translucent card peek behind) */}
          <div className="relative hidden md:block">
            <div
              className="pointer-events-none absolute top-1 -right-3 bottom-1 w-10 rounded-[16px] border border-[#76fb91]/30 bg-[#dfffe6]/65"
              aria-hidden="true"
            />
            <div className="syn-mint-hero relative flex items-center gap-4 px-4 py-2">
              <div className="min-w-[104px] max-w-[168px]">
                <div className="flex items-center gap-1 text-[10px] font-medium text-black/65">
                  <Sparkles className="h-3 w-3 shrink-0 text-black" />
                  <span className="truncate">
                    {playback.isPlaying && liveInstrumentSummary.soundingTracks.length > 0
                      ? liveInstrumentSummary.headline
                      : '实时演奏'}
                  </span>
                </div>
                <div className="font-mono-num text-lg font-semibold leading-tight text-black">
                  {formatBeatPosition(playback.currentBeat, project.timeSignature.numerator || 4)}
                </div>
              </div>

              <SpectrumVisualizer active={playback.isPlaying} width={116} height={28} />

              {/* Swiss Barcode Scrubber */}
              <div className="flex w-28 flex-col gap-1">
                <div className="flex justify-between font-mono-num text-[10px] text-black/65">
                  <span>{Math.floor(playback.currentBeat)} 拍</span>
                  <span>{Math.ceil(totalBeats)} 拍</span>
                </div>
                <div
                  className="syn-barcode-track relative h-2.5 cursor-pointer overflow-hidden"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    audioEngine.seek(Math.round(pct * totalBeats * 4) / 4);
                  }}
                  title="点击条码进度条跳转播放位置"
                >
                  <div
                    className="h-full bg-[#76fb91]"
                    style={{ width: `${Math.max(2, progressPct)}%` }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-1.5 bg-black"
                    style={{ left: `calc(${progressPct}% - 3px)` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right Filter Pills (BPM / Key / Meter — matching Synetica's date & partner pills) */}
          <div className="flex items-center gap-1.5 text-xs">
            <label
              className="flex h-8 items-center gap-1 rounded-[10px] border border-[#e6e6e6] bg-white px-2.5 shadow-2xs"
              title="演奏速度 (BPM)"
            >
              <input
                type="number"
                min={45}
                max={220}
                value={project.bpm}
                onChange={(e) => {
                  const val = Math.max(45, Math.min(220, Number(e.target.value) || 100));
                  mutateProject((p) => ({ ...p, bpm: val }), false);
                }}
                className="font-mono-num w-12 bg-transparent text-center text-xs font-semibold text-black outline-none"
              />
              <span className="text-[10px] font-medium text-[#8a8d93]">BPM</span>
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
              className="h-8 rounded-[10px] border border-[#e6e6e6] bg-white px-2.5 text-xs font-medium text-black shadow-2xs outline-none hover:border-black/30"
              title="调号"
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
                mutateProject((p) => ({ ...p, timeSignature: { numerator: n, denominator: d } }));
              }}
              className="font-mono-num h-8 rounded-[10px] border border-[#e6e6e6] bg-white px-2 text-xs font-medium text-black shadow-2xs outline-none hover:border-black/30"
              title="拍号"
            >
              <option value="4/4">4/4</option>
              <option value="3/4">3/4</option>
              <option value="6/8">6/8</option>
              <option value="2/4">2/4</option>
            </select>
          </div>
        </div>
      </section>

      {isCompact && (
        <div className="flex shrink-0 gap-1 px-3 pb-2">
          {VIEW_TAB_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex-1 rounded-[10px] border px-1.5 py-1.5 text-[11px] font-medium transition ${
                activeTab === item.id
                  ? 'border-[#76fb91] bg-[#76fb91] text-black shadow-[0_2px_8px_rgba(118,251,145,0.35)]'
                  : 'border-[#ececec] bg-white text-[#6b6e74] active:bg-[#f5f5f5]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* ═══════════ Asymmetric 72/28 Bento Workspace ═══════════ */}
      <div className="flex min-h-0 flex-1 gap-3.5 overflow-hidden px-4 pb-3.5">
        {isCompact && mobilePanelOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[1px]"
            onClick={() => setMobilePanelOpen(false)}
            aria-hidden="true"
          />
        )}
        {/* Left 72%: Live Instrument Stage + Chord Strip + Main Score Bento Card + Virtual Deck */}
        <main className="relative flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
          <LiveInstrumentStage
            summary={liveInstrumentSummary}
            selectedTrackId={activeTrack?.id}
            isPlaying={playback.isPlaying}
            onSelectTrack={setSelectedTrackId}
            onOpenInstrumentPicker={(trackId) => {
              setSelectedTrackId(trackId);
              setPickerTrackId(trackId);
            }}
          />

          <ChordStrip
            segments={chordSegments}
            beatsPerMeasure={measureBeats}
            currentBeat={playback.currentBeat}
            isPlaying={playback.isPlaying}
            onSeek={(beat) => audioEngine.seek(beat)}
          />

          <div className="syn-card min-h-0 flex-1 overflow-hidden">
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
                onSelectNote={setSelectedNoteId}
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
                onSelectNote={setSelectedNoteId}
              />
            )}
            {activeTab === 'tab' && (
              <TabView
                project={project}
                selectedTrackId={activeTrack?.id ?? ''}
                currentBeat={playback.currentBeat}
                isPlaying={playback.isPlaying}
                onSelectTrack={setSelectedTrackId}
                onSeek={(beat) => audioEngine.seek(beat)}
                onSelectNote={setSelectedNoteId}
              />
            )}
          </div>

          <VirtualInstrumentDeck
            track={activeTrack}
            keySignature={project.keySignature}
            activePlaybackMidis={activeDeckMidis}
            isRecording={isRecording}
            onToggleRecord={handleToggleRecord}
            onRecordLiveNote={handleRecordLiveNote}
          />

          {selectedNote && (
            <div className="absolute top-3 right-3 z-40 w-[238px] rounded-[16px] border border-[#ebebeb] bg-white/95 p-3 shadow-[var(--shadow-float)] backdrop-blur-md">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium tracking-wide text-[#8a8d93] uppercase">音符编辑</span>
                <button
                  type="button"
                  onClick={() => setSelectedNoteId(null)}
                  className="syn-squircle flex h-5 w-5 items-center justify-center text-[12px] leading-none"
                  aria-label="关闭音符编辑"
                >
                  ×
                </button>
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="font-mono-num text-lg font-semibold text-black">
                  {midiToNoteName(selectedNote.note.midi)}
                </span>
                <span className="truncate text-[11px] text-[#6b6e74]">{selectedNote.track.name}</span>
              </div>
              <div className="font-mono-num mt-0.5 text-[10px] text-[#8a8d93]">
                第 {selectedNote.note.startBeat.toFixed(2)} 拍 · 时值 {selectedNote.note.durationBeats.toFixed(2)} 拍
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() => patchSelectedNote({ midi: Math.max(0, selectedNote.note.midi - 1) })}
                >
                  − 半音
                </button>
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() => patchSelectedNote({ midi: Math.min(127, selectedNote.note.midi + 1) })}
                >
                  + 半音
                </button>
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() => patchSelectedNote({ midi: Math.max(0, selectedNote.note.midi - 12) })}
                >
                  − 八度
                </button>
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() => patchSelectedNote({ midi: Math.min(127, selectedNote.note.midi + 12) })}
                >
                  + 八度
                </button>
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() =>
                    patchSelectedNote({
                      durationBeats: Math.max(0.125, selectedNote.note.durationBeats / 2),
                    })
                  }
                >
                  ÷ 时值
                </button>
                <button
                  type="button"
                  className="syn-chip px-2 py-1.5 text-[11px] font-medium"
                  onClick={() =>
                    patchSelectedNote({
                      durationBeats: Math.min(16, selectedNote.note.durationBeats * 2),
                    })
                  }
                >
                  × 时值
                </button>
              </div>

              <button
                type="button"
                onClick={deleteSelectedNote}
                className="mt-1.5 w-full rounded-[10px] bg-[#0a0a0a] py-1.5 text-[11px] font-medium text-[#76fb91] transition hover:bg-[#222226]"
              >
                删除音符
              </button>
              <div className="mt-1.5 text-[10px] leading-relaxed text-[#a5a7ac]">
                ↑/↓ 半音 · Shift+↑/↓ 八度 · Del 删除 · Esc 关闭
              </div>
            </div>
          )}
        </main>

        {/* Right 28%: Docked Full-Height Mixer & Audio Copilot Panel (Synetica "Daxa" Column) */}
        <aside
          className={`syn-card flex flex-col overflow-hidden ${
            isCompact
              ? `fixed inset-y-3 right-3 z-50 w-[86vw] max-w-[340px] shadow-[var(--shadow-float)] ${
                  mobilePanelOpen ? 'flex' : 'hidden'
                }`
              : 'w-[296px] shrink-0 xl:w-[318px]'
          }`}
        >
          {/* Panel Header */}
          <button
            type="button"
            onClick={() => setMobilePanelOpen(false)}
            className="syn-squircle absolute top-2 right-2 z-10 flex h-6 w-6 items-center justify-center lg:hidden"
            aria-label="关闭混音台"
          >
            <X className="h-3 w-3" />
          </button>
          <div className="flex items-center justify-between border-b border-[#f0f0f0] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="syn-brand-pill flex h-6 w-6 items-center justify-center rounded-lg text-black">
                <BrandSparkleIcon className="h-3 w-3" />
              </span>
              <div className="flex items-center rounded-full bg-[#f2f2f2] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('mixer')}
                  className={`rounded-full px-2.5 py-1 font-medium transition ${
                    rightPanelTab === 'mixer' ? 'bg-black text-white' : 'text-[#666] hover:text-black'
                  }`}
                >
                  多轨混音
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('copilot')}
                  className={`rounded-full px-2.5 py-1 font-medium transition ${
                    rightPanelTab === 'copilot' ? 'bg-black text-white' : 'text-[#666] hover:text-black'
                  }`}
                >
                  扒谱助手
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => (rightPanelTab === 'mixer' ? handleAddTrack() : setTranscriberOpen(true))}
              className="syn-squircle flex h-7 w-7 items-center justify-center"
              title={rightPanelTab === 'mixer' ? '添加乐器轨' : '展开完整扒谱工作台'}
            >
              {rightPanelTab === 'mixer' ? <Plus className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          {rightPanelTab === 'mixer' ? (
            <>
              {/* Track List */}
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {project.tracks.map((tr, idx) => {
                  const isSelected = tr.id === activeTrack?.id;
                  const inst = INSTRUMENT_MAP[tr.instrument];
                  const live = liveStateByTrackId.get(tr.id);
                  const isSoundingNow = Boolean(live?.isSounding);
                  const liveNoteText = live?.activeLabels.join(' · ') ?? '';
                  const volPct = Math.round(tr.volume * 100);

                  return (
                    <div
                      key={tr.id}
                      onClick={() => setSelectedTrackId(tr.id)}
                      className={`group relative cursor-pointer rounded-[14px] border p-3 transition-all ${
                        isSoundingNow
                          ? 'border-[#76fb91] bg-[#effff2] shadow-[0_4px_16px_rgba(118,251,145,0.24)]'
                          : isSelected
                            ? 'border-black/15 bg-[#f7faf7] shadow-[0_2px_12px_rgba(0,0,0,0.04)]'
                            : 'border-[#f0f0f0] bg-white hover:border-[#dcdcdc] hover:bg-[#fafafa]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full transition-transform ${
                              isSoundingNow ? 'scale-125 bg-[#16a34a] ring-4 ring-[#76fb91]/50' : ''
                            }`}
                            style={!isSoundingNow ? { backgroundColor: tr.color } : undefined}
                          />
                          <input
                            type="text"
                            value={tr.name}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => handleUpdateTrack(tr.id, { name: e.target.value })}
                            className="min-w-0 flex-1 truncate rounded bg-transparent text-xs font-semibold text-black outline-none focus:bg-white focus:px-1"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          {isSoundingNow && (
                            <MiniMeterBars active={true} intensity={live?.intensity ?? 0.6} />
                          )}
                          <span className="font-mono-num text-[10px] text-[#8a8d93]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteTrack(tr.id);
                            }}
                            className="rounded-md p-1 text-[#a1a1aa] opacity-0 transition hover:bg-[#fee2e2] hover:text-[#dc2626] group-hover:opacity-100"
                            title="删除轨道"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>

                      {/* Instrument Switch Pill — lights up in high-contrast ink+mint when sounding */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTrackId(tr.id);
                          setPickerTrackId(tr.id);
                        }}
                        className={`mt-2 flex w-full items-center justify-between rounded-[10px] px-2.5 py-1.5 text-[11px] font-medium transition ${
                          isSoundingNow
                            ? 'bg-black text-white shadow-xs'
                            : 'bg-[#f2f2f2] text-[#18181b] hover:bg-[#e8ffed]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: isSoundingNow ? '#76fb91' : inst?.accentColor ?? tr.color }}
                          />
                          <span className="truncate font-semibold">
                            {isAudioTrack(tr) ? '原声参考轨' : inst?.name ?? tr.instrument}
                          </span>
                        </span>
                        <span
                          className={`ml-2 flex shrink-0 items-center gap-1 text-[10px] ${
                            isSoundingNow ? 'font-mono-num font-semibold text-[#76fb91]' : 'text-[#666]'
                          }`}
                        >
                          <span>
                            {isSoundingNow && liveNoteText
                              ? liveNoteText
                              : isAudioTrack(tr)
                                ? '原声轨'
                                : `${tr.notes.length} 音`}
                          </span>
                          <ArrowUpRight className="h-3 w-3" />
                        </span>
                      </button>

                      {/* Mute / Solo + Swiss Barcode Volume Slider */}
                      <div className="mt-2.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateTrack(tr.id, { muted: !tr.muted });
                          }}
                          className={`h-6 w-6 rounded-[7px] text-[10px] font-semibold transition ${
                            tr.muted
                              ? 'bg-[#ef4444] text-white'
                              : 'bg-[#f2f2f2] text-[#666] hover:bg-[#e5e5e5] hover:text-black'
                          }`}
                          title="静音"
                        >
                          M
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUpdateTrack(tr.id, { solo: !tr.solo });
                          }}
                          className={`h-6 w-6 rounded-[7px] text-[10px] font-semibold transition ${
                            tr.solo
                              ? 'bg-[#76fb91] text-black'
                              : 'bg-[#f2f2f2] text-[#666] hover:bg-[#e5e5e5] hover:text-black'
                          }`}
                          title="独奏"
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
                          className="syn-slider flex-1"
                          title={`音量 ${volPct}%`}
                        />

                        <span className="font-mono-num w-7 text-right text-[10px] font-medium text-[#73767d]">
                          {volPct}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Master Output Footer */}
              <div className="border-t border-[#f0f0f0] bg-[#fafafa] p-3.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 font-medium text-[#52525b]">
                    {masterVol <= 0.01 ? (
                      <VolumeX className="h-3.5 w-3.5 text-[#ef4444]" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 text-black" />
                    )}
                    <span>主输出电平</span>
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-black">
                    {Math.round(masterVol * 100)}
                    <sup className="ml-0.5 text-[9px] text-[#73767d]">%</sup>
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.1}
                  step={0.02}
                  value={masterVol}
                  onChange={(e) => setMasterVol(Number(e.target.value))}
                  className="syn-slider mt-1.5 w-full"
                />
              </div>
            </>
          ) : (
            /* Docked Daxa-Style Audio Transcriber Copilot */
            <div className="flex flex-1 flex-col justify-between p-4">
              <div className="space-y-4 overflow-y-auto">
                {/* Summary KPI Bubble */}
                <div className="rounded-[14px] bg-[#f7f7f7] p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-[#73767d]">
                    <span>当前乐谱概览</span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono-num text-[10px] font-medium text-black">
                      {keyInfo.jianpuLabel}
                    </span>
                  </div>
                  <div className="mt-2.5 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#666]">速度 · 拍号</span>
                      <span className="font-mono-num font-semibold text-black">
                        {project.bpm} BPM · {project.timeSignature.numerator}/{project.timeSignature.denominator}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#666]">音轨分布</span>
                      <span className="font-mono-num font-semibold text-black">
                        {project.tracks.length} 轨 / {totalNotes} 音符
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#666]">当前焦点乐器</span>
                      <span className="font-semibold text-black">
                        {activeTrack ? INSTRUMENT_MAP[activeTrack.instrument]?.name : '—'}
                      </span>
                    </div>
                  </div>
                  {/* Inline Synetica Barcode Bar */}
                  <div className="syn-barcode-track mt-3 flex h-3 overflow-hidden">
                    <div className="h-full bg-[#76fb91]" style={{ width: '28%' }} />
                    <div className="h-full w-2.5 bg-black" />
                  </div>
                </div>

                {/* Track Distribution Table */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#8a8d93]">声部音符占比</div>
                  {project.tracks.map((tr) => {
                    const share = totalNotes > 0 ? Math.round((tr.notes.length / totalNotes) * 100) : 0;
                    return (
                      <div key={tr.id} className="flex items-center justify-between text-xs">
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-[#4b4d52]">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tr.color }} />
                          <span className="truncate">{tr.name}</span>
                        </span>
                        <span className="font-mono-num ml-2 font-medium text-black">{share}%</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Quick Action Chips (Echoing Synetica's Files / Images / Audio Chat Chips) */}
              <div className="mt-4 space-y-2.5 border-t border-[#f0f0f0] pt-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTranscriberOpen(true)}
                    className="syn-chip flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
                  >
                    <FileAudio className="h-3.5 w-3.5" />
                    <span>音频文件</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranscriberOpen(true)}
                    className="syn-chip flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    <span>麦克风实录</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranscriberOpen(true)}
                    className="syn-chip flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>测试演示</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setTranscriberOpen(true)}
                  className="flex w-full items-center justify-between rounded-[12px] bg-[#f2f2f2] p-1.5 pl-3 text-xs text-[#666] transition hover:bg-[#ebebeb]"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>打开完整音频扒谱与频谱台</span>
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-[9px] bg-black text-white">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </span>
                </button>
              </div>
            </div>
          )}
        </aside>

        {isCompact && !mobilePanelOpen && (
          <button
            type="button"
            onClick={() => setMobilePanelOpen(true)}
            className="fixed right-4 bottom-[92px] z-40 flex h-11 w-11 items-center justify-center rounded-full bg-[#0a0a0a] text-[#76fb91] shadow-[var(--shadow-float)] active:scale-95"
            aria-label="打开混音台"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        )}
      </div>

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
        onImportProject={(imported, audio) => {
          if (!audio) {
            loadProject(imported, `已载入扒谱结果（${imported.tracks.length} 轨）`);
            return;
          }
          const clipTrack = createAudioClipTrack(audio.buffer, audio.name, {
            trimStartSec: audio.trimStartSec,
          });
          if (clipTrack.audio) registerAudioClipBuffer(clipTrack.audio.id, audio.buffer);
          const merged: ScoreProject = {
            ...imported,
            sourceAudioName: audio.name,
            tracks: [...imported.tracks, clipTrack],
          };
          loadProject(merged, `已载入扒谱结果 + 原声轨（${merged.tracks.length} 轨）`);
        }}
      />

      {/* Crisp Floating Toast */}
      {toast && (
        <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-full bg-black px-4 py-2 text-xs font-medium text-white shadow-xl">
          <span className="h-2 w-2 rounded-full bg-[#76fb91]" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}

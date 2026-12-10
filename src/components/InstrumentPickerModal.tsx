import React, { useState } from 'react';
import { Check, Volume2, X } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { CATEGORY_META, INSTRUMENTS } from '../data/instruments';
import { InstrumentCategory, InstrumentId } from '../types/music';

interface InstrumentPickerModalProps {
  open: boolean;
  currentInstrument: InstrumentId;
  onSelect: (instrument: InstrumentId) => void;
  onClose: () => void;
}

export const InstrumentPickerModal: React.FC<InstrumentPickerModalProps> = ({
  open,
  currentInstrument,
  onSelect,
  onClose,
}) => {
  const [category, setCategory] = useState<'all' | InstrumentCategory>('all');

  if (!open) return null;

  const filtered =
    category === 'all' ? INSTRUMENTS : INSTRUMENTS.filter((i) => i.category === category);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-[#121723] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-white">选择模拟乐器音色库</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              内置 19 种物理建模 / 共振峰 / 模态合成乐器，全部离线实时发声，点击喇叭按钮可即时试听
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800/80 bg-[#0e131d] px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`rounded-lg px-3 py-1.5 font-medium transition ${
              category === 'all'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            全部乐器 ({INSTRUMENTS.length})
          </button>
          {(['modern', 'classical', 'folk'] as InstrumentCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                category === cat
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {CATEGORY_META[cat].label} ({INSTRUMENTS.filter((i) => i.category === cat).length})
            </button>
          ))}
        </div>

        {/* Instrument Grid */}
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((inst) => {
            const isSelected = inst.id === currentInstrument;
            const catMeta = CATEGORY_META[inst.category];
            return (
              <div
                key={inst.id}
                onClick={() => {
                  audioEngine.previewInstrumentDemo(inst.id);
                  onSelect(inst.id);
                  onClose();
                }}
                className={`group relative flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 transition ${
                  isSelected
                    ? 'border-amber-400 bg-amber-500/10 shadow-lg shadow-amber-500/10'
                    : 'border-slate-800 bg-[#161d2c] hover:border-slate-600 hover:bg-[#1b2436]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-3 w-3 rounded-full"
                        style={{ backgroundColor: inst.accentColor }}
                      />
                      <div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                          <span>{inst.name}</span>
                          {isSelected && <Check className="h-4 w-4 text-amber-400" />}
                        </div>
                        <div className="text-[11px] text-slate-400">{inst.englishName}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.previewInstrumentDemo(inst.id);
                      }}
                      className="rounded-lg border border-slate-700 bg-slate-900/90 p-1.5 text-slate-300 transition hover:border-amber-400 hover:text-amber-300"
                      title="试听该乐器音色"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-400">{inst.description}</p>
                </div>

                <div className="mt-3 flex items-center justify-between pt-2 border-t border-slate-800/70">
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] ${catMeta.badgeClass}`}>
                    {catMeta.label}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {inst.isPercussion ? '打击乐鼓垫' : '支持多音合奏'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

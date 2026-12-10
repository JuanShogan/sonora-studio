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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[3px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-[#e6e6e6] bg-white shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#f0f0f0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="syn-brand-pill inline-block h-3 w-3 rounded-full" />
            <h3 className="font-display text-base font-semibold text-black">
              模拟乐器音色库
            </h3>
            <span className="rounded-full bg-[#f3f3f3] px-2.5 py-0.5 font-mono-num text-[11px] font-medium text-[#666]">
              {INSTRUMENTS.length} 种离线音色
            </span>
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

        {/* Category Pill Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-[#f0f0f0] bg-[#fafafa] px-6 py-3">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              category === 'all' ? 'bg-black text-white' : 'bg-white text-[#666] hover:text-black'
            }`}
          >
            全部乐器 ({INSTRUMENTS.length})
          </button>
          {(['modern', 'classical', 'folk'] as InstrumentCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                category === cat ? 'bg-black text-white' : 'bg-white text-[#666] hover:text-black'
              }`}
            >
              {CATEGORY_META[cat].label} ({INSTRUMENTS.filter((i) => i.category === cat).length})
            </button>
          ))}
        </div>

        {/* Instrument Bento Grid */}
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto bg-[#f6f7f7] p-5 sm:grid-cols-2 lg:grid-cols-3">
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
                className={`group flex cursor-pointer flex-col justify-between rounded-[16px] border p-4 transition-all ${
                  isSelected
                    ? 'border-[#76fb91] bg-[#effff2] shadow-sm'
                    : 'border-[#ececec] bg-white hover:border-black/20 hover:shadow-sm'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-black">
                        <span>{inst.name}</span>
                        {isSelected && (
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-black text-[#76fb91]">
                            <Check className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[11px] text-[#8a8d93]">
                        {inst.englishName}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.previewInstrumentDemo(inst.id);
                      }}
                      className="syn-squircle flex h-8 w-8 shrink-0 items-center justify-center"
                      title="试听音色"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[#666]">
                    {inst.description}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-black/5 pt-2.5 font-mono-num text-[10px] text-[#8a8d93]">
                  <span className="rounded-full bg-black/5 px-2 py-0.5 font-medium text-[#4b4d52]">
                    {catMeta.label}
                  </span>
                  <span>{inst.isPercussion ? '打击乐' : `GM ${String(inst.gmProgram).padStart(3, '0')}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

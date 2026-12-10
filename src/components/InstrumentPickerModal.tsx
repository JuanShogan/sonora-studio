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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-[6px] border border-[color:var(--line-strong)] bg-[var(--surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[color:var(--line)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--accent)]" />
            <h3 className="text-sm font-semibold tracking-wide text-[color:var(--ink)]">
              乐器音色库
            </h3>
            <span className="font-mono-num text-[11px] text-[color:var(--dim)]">
              // {INSTRUMENTS.length} INSTRUMENTS
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hw-btn h-7 w-7"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[color:var(--line)] bg-[var(--bg)] px-5">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={`relative px-3 py-2 text-xs font-medium transition ${
              category === 'all' ? 'text-[color:var(--ink)]' : 'text-[color:var(--muted)] hover:text-[color:var(--ink)]'
            }`}
          >
            全部乐器 ({INSTRUMENTS.length})
            {category === 'all' && <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[var(--accent)]" />}
          </button>
          {(['modern', 'classical', 'folk'] as InstrumentCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`relative px-3 py-2 text-xs font-medium transition ${
                category === cat ? 'text-[color:var(--ink)]' : 'text-[color:var(--muted)] hover:text-[color:var(--ink)]'
              }`}
            >
              {CATEGORY_META[cat].label} ({INSTRUMENTS.filter((i) => i.category === cat).length})
              {category === cat && <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[var(--accent)]" />}
            </button>
          ))}
        </div>

        {/* Instrument Grid */}
        <div className="grid flex-1 grid-cols-1 gap-px overflow-y-auto bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-3">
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
                className={`group relative flex cursor-pointer flex-col justify-between p-4 transition-colors ${
                  isSelected
                    ? 'bg-[var(--surface-2)]'
                    : 'bg-[var(--surface)] hover:bg-[var(--surface-2)]'
                }`}
              >
                {isSelected && (
                  <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-[var(--accent)]" />
                )}

                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-[color:var(--ink)]">
                        <span>{inst.name}</span>
                        {isSelected && <Check className="h-3.5 w-3.5 text-[color:var(--accent)]" />}
                      </div>
                      <div className="font-mono-num text-[10px] text-[color:var(--dim)]">
                        {inst.englishName}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        audioEngine.previewInstrumentDemo(inst.id);
                      }}
                      className="hw-btn h-7 w-7 shrink-0"
                      title="试听音色"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[color:var(--muted)]">
                    {inst.description}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[color:var(--line)] pt-2 font-mono-num text-[10px] text-[color:var(--dim)]">
                  <span>{catMeta.label}</span>
                  <span>{inst.isPercussion ? 'PERCUSSION' : `GM ${String(inst.gmProgram).padStart(3, '0')}`}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

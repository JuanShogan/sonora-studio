import { describe, expect, it } from 'vitest';
import { InstrumentId } from '../types/music';
import {
  CATEGORY_META,
  DRUM_808_PADS,
  INSTRUMENTS,
  INSTRUMENT_MAP,
  mapGmProgramToInstrument,
} from '../data/instruments';
import { TAB_INSTRUMENTS, tuningForInstrument } from '../utils/tabMapping';

const EXPANDED_INSTRUMENTS: InstrumentId[] = [
  'synth_supersaw',
  'synth_fm_bell',
  'synth_sub_bass',
  'synth_warm_pad',
  'synth_pluck',
  'synth_acid_bass',
  'chiptune_lead',
  'choir_pad',
  'drum_808',
  'guqin',
  'marimba',
  'alto_sax',
  'hammond_organ',
  'accordion',
  'nylon_guitar',
  'overdrive_guitar',
  'ukulele',
  'upright_bass',
  'harpsichord',
  'pipe_organ',
  'string_ensemble',
  'oboe',
  'trumpet',
  'french_horn',
  'vibraphone',
  'music_box',
  'timpani',
  'yangqin',
  'xiao',
  'suona',
  'sheng',
  'matouqin',
  'kalimba',
  'handpan',
];

describe('Instrument catalog integrity', () => {
  it('exposes every instrument through the lookup map', () => {
    expect(INSTRUMENTS.length).toBeGreaterThanOrEqual(50);
    expect(Object.keys(INSTRUMENT_MAP)).toHaveLength(INSTRUMENTS.length);
    for (const inst of INSTRUMENTS) {
      expect(INSTRUMENT_MAP[inst.id].name).toBe(inst.name);
    }
  });

  it('keeps ids unique and every field filled', () => {
    const ids = INSTRUMENTS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const inst of INSTRUMENTS) {
      expect(inst.name.length).toBeGreaterThan(0);
      expect(inst.englishName.length).toBeGreaterThan(0);
      expect(inst.shortLabel.length).toBeGreaterThan(0);
      expect(inst.description.length).toBeGreaterThan(4);
      expect(inst.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it('keeps GM programs and playable ranges inside MIDI bounds', () => {
    for (const inst of INSTRUMENTS) {
      expect(inst.gmProgram).toBeGreaterThanOrEqual(0);
      // 128 是工程内「打击乐通道」的哨兵值，只允许打击乐使用
      expect(inst.gmProgram).toBeLessThanOrEqual(128);
      if (inst.gmProgram === 128) {
        expect(inst.isPercussion).toBe(true);
      }
      const [lo, hi] = inst.range;
      expect(lo).toBeGreaterThanOrEqual(0);
      expect(hi).toBeLessThanOrEqual(127);
      expect(lo).toBeLessThan(hi);
    }
  });

  it('covers all four categories with a usable spread', () => {
    const counts = new Map<string, number>();
    for (const inst of INSTRUMENTS) {
      counts.set(inst.category, (counts.get(inst.category) ?? 0) + 1);
    }
    expect(Object.keys(CATEGORY_META)).toHaveLength(4);
    for (const category of Object.keys(CATEGORY_META)) {
      expect(counts.get(category) ?? 0).toBeGreaterThanOrEqual(10);
    }
  });

  it('includes all expanded acoustic, folk, orchestral, and electronic instruments', () => {
    for (const id of EXPANDED_INSTRUMENTS) {
      expect(INSTRUMENT_MAP[id]).toBeDefined();
    }
    expect(INSTRUMENT_MAP.synth_sub_bass.defaultClef).toBe('bass');
    expect(INSTRUMENT_MAP.synth_fm_bell.category).toBe('electronic');
    expect(INSTRUMENT_MAP.drum_808.isPercussion).toBe(true);
    expect(DRUM_808_PADS).toHaveLength(8);
    expect(INSTRUMENT_MAP.guqin.category).toBe('folk');
    expect(INSTRUMENT_MAP.marimba.category).toBe('classical');
    expect(INSTRUMENT_MAP.alto_sax.category).toBe('modern');
    expect(mapGmProgramToInstrument(65)).toBe('alto_sax');
    expect(mapGmProgramToInstrument(56)).toBe('trumpet');
    expect(mapGmProgramToInstrument(111)).toBe('suona');
    expect(TAB_INSTRUMENTS).toContain('ukulele');
    expect(tuningForInstrument('ukulele').strings).toEqual([67, 60, 64, 69]);
  });
});

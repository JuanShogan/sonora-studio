import { describe, expect, it } from 'vitest';
import { InstrumentId } from '../types/music';
import {
  CATEGORY_META,
  DRUM_808_PADS,
  INSTRUMENTS,
  INSTRUMENT_MAP,
  LATIN_PERCUSSION_PADS,
  mapGmProgramToInstrument,
} from '../data/instruments';
import { TAB_INSTRUMENTS, tuningForInstrument } from '../utils/tabMapping';

const EXPANDED_INSTRUMENTS: InstrumentId[] = [
  'synth_supersaw',
  'synth_fm_bell',
  'synth_sub_bass',
  'synth_reese_bass',
  'synth_warm_pad',
  'glass_pad',
  'synth_pluck',
  'synth_brass',
  'synth_acid_bass',
  'chiptune_lead',
  'choir_pad',
  'lead_vocal_soprano',
  'lead_vocal_tenor',
  'lofi_keys',
  'drum_808',
  'latin_percussion',
  'guqin',
  'zhongruan',
  'shakuhachi',
  'hulusi',
  'bawu',
  'pan_flute',
  'ocarina',
  'sitar',
  'steel_drums',
  'marimba',
  'xylophone',
  'felt_piano',
  'celesta',
  'viola',
  'pizzicato_strings',
  'bassoon',
  'trombone',
  'tuba',
  'brass_section',
  'tubular_bells',
  'wurlitzer_ep',
  'clavinet',
  'twelve_string_guitar',
  'jazz_guitar',
  'metal_guitar',
  'banjo',
  'mandolin',
  'slap_bass',
  'harmonica',
  'alto_sax',
  'tenor_sax',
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
    expect(INSTRUMENTS.length).toBeGreaterThanOrEqual(88);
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
    expect(INSTRUMENT_MAP.lead_vocal_soprano.category).toBe('electronic');
    expect(INSTRUMENT_MAP.drum_808.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.latin_percussion.isPercussion).toBe(true);
    expect(DRUM_808_PADS).toHaveLength(8);
    expect(LATIN_PERCUSSION_PADS).toHaveLength(8);
    expect(INSTRUMENT_MAP.guqin.category).toBe('folk');
    expect(INSTRUMENT_MAP.marimba.category).toBe('classical');
    expect(INSTRUMENT_MAP.alto_sax.category).toBe('modern');
    expect(mapGmProgramToInstrument(65)).toBe('alto_sax');
    expect(mapGmProgramToInstrument(53)).toBe('lead_vocal_soprano');
    expect(mapGmProgramToInstrument(22)).toBe('harmonica');
    expect(mapGmProgramToInstrument(36)).toBe('slap_bass');
    expect(mapGmProgramToInstrument(56)).toBe('trumpet');
    expect(mapGmProgramToInstrument(61)).toBe('brass_section');
    expect(mapGmProgramToInstrument(104)).toBe('sitar');
    expect(mapGmProgramToInstrument(111)).toBe('suona');
    expect(TAB_INSTRUMENTS).toContain('ukulele');
    expect(TAB_INSTRUMENTS).toContain('mandolin');
    expect(TAB_INSTRUMENTS).toContain('zhongruan');
    expect(tuningForInstrument('ukulele').strings).toEqual([67, 60, 64, 69]);
    expect(tuningForInstrument('zhongruan').strings).toEqual([43, 50, 55, 62]);
  });
});

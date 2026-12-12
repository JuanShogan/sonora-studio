import { describe, expect, it } from 'vitest';
import { InstrumentId } from '../types/music';
import {
  CATEGORY_META,
  CHINESE_WAR_DRUMS_PADS,
  DRUM_808_PADS,
  DRUM_EDM_909_PADS,
  DRUM_INDUSTRIAL_WAR_PADS,
  DRUM_JAZZ_BRUSH_PADS,
  DRUM_KIT_PADS,
  DRUM_LOFI_VINYL_PADS,
  DRUM_ORCHESTRAL_TAIKO_PADS,
  INSTRUMENTS,
  INSTRUMENT_MAP,
  LATIN_PERCUSSION_PADS,
  TANGGU_PADS,
  getDrumPadsForInstrument,
  mapGmProgramToInstrument,
} from '../data/instruments';
import { MATCHABLE_MELODIC_IDS } from '../transcription/timbreClassifier';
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
  // 38 newly added genre/world/electronic instruments & 4 drum kits
  'bright_pop_piano',
  'upright_piano',
  'honky_tonk_piano',
  'dx7_ep',
  'fingerstyle_guitar',
  'chorus_electric_guitar',
  'crunch_guitar',
  'muted_guitar',
  'pick_bass',
  'fretless_bass',
  'bass_808_glide',
  'pop_female_vocal',
  'pop_male_vocal',
  'vocal_alto_hum',
  'vocal_chop_lead',
  'chamber_strings',
  'staccato_strings',
  'contrabass',
  'piccolo',
  'english_horn',
  'muted_trumpet',
  'soprano_sax',
  'glockenspiel',
  'bandoneon',
  'koto',
  'shamisen',
  'oud',
  'bagpipes',
  'irish_whistle',
  'future_bass_chord',
  'phonk_cowbell',
  'synth_arp_bell',
  'synth_moog_bass',
  'chiptune_square',
  'drum_edm_909',
  'drum_jazz_brush',
  'drum_lofi_vinyl',
  'drum_orchestral_taiko',
  // 6 epic Chinese symphonic & cinematic timbres
  'jinghu',
  'war_horn',
  'cinematic_braam',
  'epic_choir',
  'hybrid_epic_bass',
  'chinese_war_drums',
  // 5 Modern Warfare Middle Eastern & tactical industrial timbres
  'kamancheh',
  'mizmar',
  'electric_cello',
  'tactical_pulse_synth',
  'drum_industrial_war',
];

describe('Instrument catalog integrity', () => {
  it('exposes every instrument through the lookup map', () => {
    expect(INSTRUMENTS.length).toBe(157);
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
    expect(DRUM_EDM_909_PADS).toHaveLength(8);
    expect(DRUM_JAZZ_BRUSH_PADS).toHaveLength(8);
    expect(DRUM_LOFI_VINYL_PADS).toHaveLength(8);
    expect(DRUM_ORCHESTRAL_TAIKO_PADS).toHaveLength(8);
    expect(CHINESE_WAR_DRUMS_PADS).toHaveLength(8);
    expect(DRUM_INDUSTRIAL_WAR_PADS).toHaveLength(8);
    expect(getDrumPadsForInstrument('drum_kit')).toBe(DRUM_KIT_PADS);
    expect(getDrumPadsForInstrument('tanggu')).toBe(TANGGU_PADS);
    expect(getDrumPadsForInstrument('drum_808')).toBe(DRUM_808_PADS);
    expect(getDrumPadsForInstrument('latin_percussion')).toBe(LATIN_PERCUSSION_PADS);
    expect(getDrumPadsForInstrument('drum_edm_909')).toBe(DRUM_EDM_909_PADS);
    expect(getDrumPadsForInstrument('drum_jazz_brush')).toBe(DRUM_JAZZ_BRUSH_PADS);
    expect(getDrumPadsForInstrument('drum_lofi_vinyl')).toBe(DRUM_LOFI_VINYL_PADS);
    expect(getDrumPadsForInstrument('drum_orchestral_taiko')).toBe(DRUM_ORCHESTRAL_TAIKO_PADS);
    expect(getDrumPadsForInstrument('chinese_war_drums')).toBe(CHINESE_WAR_DRUMS_PADS);
    expect(getDrumPadsForInstrument('drum_industrial_war')).toBe(DRUM_INDUSTRIAL_WAR_PADS);
    expect(INSTRUMENT_MAP.chinese_war_drums.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.drum_industrial_war.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.drum_edm_909.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.drum_jazz_brush.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.drum_lofi_vinyl.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.drum_orchestral_taiko.isPercussion).toBe(true);
    expect(INSTRUMENT_MAP.guqin.category).toBe('folk');
    expect(INSTRUMENT_MAP.marimba.category).toBe('classical');
    expect(INSTRUMENT_MAP.alto_sax.category).toBe('modern');
    expect(mapGmProgramToInstrument(1)).toBe('bright_pop_piano');
    expect(mapGmProgramToInstrument(9)).toBe('glockenspiel');
    expect(mapGmProgramToInstrument(23)).toBe('bandoneon');
    expect(mapGmProgramToInstrument(28)).toBe('muted_guitar');
    expect(mapGmProgramToInstrument(34)).toBe('pick_bass');
    expect(mapGmProgramToInstrument(35)).toBe('fretless_bass');
    expect(mapGmProgramToInstrument(59)).toBe('muted_trumpet');
    expect(mapGmProgramToInstrument(64)).toBe('soprano_sax');
    expect(mapGmProgramToInstrument(65)).toBe('alto_sax');
    expect(mapGmProgramToInstrument(69)).toBe('english_horn');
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
    expect(TAB_INSTRUMENTS).toContain('fingerstyle_guitar');
    expect(TAB_INSTRUMENTS).toContain('pick_bass');
    expect(TAB_INSTRUMENTS).toContain('shamisen');
    expect(TAB_INSTRUMENTS).toContain('oud');
    expect(tuningForInstrument('ukulele').strings).toEqual([67, 60, 64, 69]);
    expect(tuningForInstrument('zhongruan').strings).toEqual([43, 50, 55, 62]);
    expect(tuningForInstrument('shamisen').strings).toEqual([47, 52, 59]);
    expect(tuningForInstrument('oud').strings).toEqual([38, 43, 45, 50, 55, 60]);
  });

  it('registers every non-percussion instrument in the automatic timbre classifier', () => {
    const matchSet = new Set(MATCHABLE_MELODIC_IDS);
    const melodic = INSTRUMENTS.filter((i) => !i.isPercussion);
    expect(melodic.length).toBe(147);
    for (const inst of melodic) {
      expect(matchSet.has(inst.id)).toBe(true);
    }
    expect(MATCHABLE_MELODIC_IDS.length).toBe(melodic.length);
  });
});

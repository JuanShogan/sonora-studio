import { INSTRUMENT_MAP } from '../data/instruments';
import { NoteEvent, ScoreProject, TimeSignature, Track } from '../types/music';
import { beatsPerMeasure, getKeyInfo } from './musicTheory';

/**
 * MusicXML 4.0（partwise）导出，纯字符串生成，无外部依赖。
 *
 * 约定：工程内部 1 拍 = 四分音符；divisions 表示每四分音符的 tick 数；
 * 跨小节线的音会按小节拆成带 tie 的多个 note，保证小节时值加总正确。
 */

export interface MusicXmlOptions {
  /** 每四分音符 tick 数，默认 480 */
  divisions?: number;
  /** 时值量化网格（拍），默认 0.25（1/16） */
  quantizeBeats?: number;
  /** 是否导出打击乐轨，默认 false（打击乐没有固定音高，MusicXML 需 unpitched） */
  includePercussion?: boolean;
  /** 文件头里的软件名 */
  software?: string;
}

export interface BarNote {
  midi: number;
  startBeat: number;
  durationBeats: number;
  /** 该段之后还要接到下一小节（tie start） */
  tieStart: boolean;
  /** 该段是上一小节延续过来的（tie stop） */
  tieStop: boolean;
}

const STEPS = ['C', 'C', 'D', 'D', 'E', 'F', 'F', 'G', 'G', 'A', 'A', 'B'];
const ALTERS = [0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0];

const isPercussionTrack = (track: Track): boolean => Boolean(INSTRUMENT_MAP[track.instrument]?.isPercussion);

export function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function pitchToMusicXmlParts(midi: number): { step: string; alter: number; octave: number } {
  const m = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(m / 12) - 1;
  const pc = ((m % 12) + 12) % 12;
  return { step: STEPS[pc], alter: ALTERS[pc], octave };
}

function quantize(value: number, grid: number): number {
  if (!(grid > 0)) return value;
  return Math.round(value / grid) * grid;
}

function roundToTicks(beats: number, divisions: number): number {
  return Math.max(1, Math.round(beats * divisions));
}

/**
 * 把跨小节线的音符按小节切开，返回按时间排序的分段（含 tie 标记）。
 */
export function splitNotesAtBarlines(
  notes: NoteEvent[],
  measureBeats: number,
  quantizeBeats = 0.25
): BarNote[] {
  const bar = Math.max(0.25, Number(measureBeats) || 4);
  const out: BarNote[] = [];

  for (const note of [...notes].sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi)) {
    let start = Math.max(0, quantize(note.startBeat, quantizeBeats));
    let remaining = Math.max(quantizeBeats, quantize(note.durationBeats, quantizeBeats));
    let segmentIndex = 0;

    while (remaining > 1e-9) {
      const barEnd = (Math.floor(start / bar) + 1) * bar;
      const space = barEnd - start;
      const take = Math.min(remaining, space);
      const crosses = remaining - take > 1e-9;
      out.push({
        midi: note.midi,
        startBeat: start,
        durationBeats: take,
        tieStart: crosses,
        tieStop: segmentIndex > 0,
      });
      remaining -= take;
      start = barEnd;
      segmentIndex += 1;
    }
  }

  return out;
}

function typeElement(beats: number): string {
  const table: { value: number; type: string; dot: boolean }[] = [
    { value: 4, type: 'whole', dot: false },
    { value: 3, type: 'half', dot: true },
    { value: 2, type: 'half', dot: false },
    { value: 1.5, type: 'quarter', dot: true },
    { value: 1, type: 'quarter', dot: false },
    { value: 0.75, type: 'eighth', dot: true },
    { value: 0.5, type: 'eighth', dot: false },
    { value: 0.375, type: '16th', dot: true },
    { value: 0.25, type: '16th', dot: false },
    { value: 0.125, type: '32nd', dot: false },
  ];
  const hit = table.find((row) => Math.abs(row.value - beats) < 1e-6);
  if (!hit) return '';
  return `${hit.dot ? '<dot/>' : ''}<type>${hit.type}</type>`;
}

function noteToXml(seg: BarNote, divisions: number): string {
  const { step, alter, octave } = pitchToMusicXmlParts(seg.midi);
  const duration = roundToTicks(seg.durationBeats, divisions);
  const tieStart = seg.tieStart ? '<tie type="start"/>' : '';
  const tieStop = seg.tieStop ? '<tie type="stop"/>' : '';
  const notations: string[] = [];
  if (seg.tieStart) notations.push('<tied type="start"/>');
  if (seg.tieStop) notations.push('<tied type="stop"/>');
  const notationXml = notations.length > 0 ? `<notations>${notations.join('')}</notations>` : '';

  return (
    '<note>' +
    `<pitch><step>${step}</step>${alter !== 0 ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
    `<duration>${duration}</duration>` +
    tieStop +
    tieStart +
    '<voice>1</voice>' +
    typeElement(seg.durationBeats) +
    notationXml +
    '</note>'
  );
}

function restToXml(beats: number, divisions: number): string {
  return (
    '<note><rest/>' +
    `<duration>${roundToTicks(beats, divisions)}</duration>` +
    '<voice>1</voice>' +
    typeElement(beats) +
    '</note>'
  );
}

function clefXml(track: Track): string {
  const inst = INSTRUMENT_MAP[track.instrument];
  if (inst?.isPercussion) {
    return '<clef><sign>percussion</sign><line>2</line></clef>';
  }
  if (inst?.defaultClef === 'bass') {
    return '<clef><sign>F</sign><line>4</line></clef>';
  }
  return '<clef><sign>G</sign><line>2</line></clef>';
}

function attributesXml(
  project: ScoreProject,
  track: Track,
  divisions: number,
  ts: TimeSignature
): string {
  const fifths = getKeyInfo(project.keySignature).fifths;
  return (
    '<attributes>' +
    `<divisions>${divisions}</divisions>` +
    `<key><fifths>${fifths}</fifths></key>` +
    `<time><beats>${ts.numerator}</beats><beat-type>${ts.denominator}</beat-type></time>` +
    clefXml(track) +
    '</attributes>' +
    `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>` +
    `<per-minute>${Math.round(project.bpm)}</per-minute></metronome></direction-type>` +
    `<sound tempo="${Math.round(project.bpm)}"/></direction>`
  );
}

/** 生成 MusicXML 文本（带 XML 声明与 DTD，可直接被 MuseScore / Finale 打开）。 */
export function exportScoreToMusicXml(
  project: ScoreProject,
  options: MusicXmlOptions = {}
): string {
  const divisions = Math.max(1, Math.round(options.divisions ?? 480));
  const grid = options.quantizeBeats ?? 0.25;
  const ts = project.timeSignature ?? { numerator: 4, denominator: 4 };
  const measureBeats = beatsPerMeasure(ts);
  const bars = splitNotesAtBarlines(
    project.tracks.flatMap((t) => t.notes),
    measureBeats,
    grid
  );

  const tracks = project.tracks.filter(
    (t) => options.includePercussion || !isPercussionTrack(t)
  );
  const totalNotes = Math.max(
    bars.length > 0 ? Math.max(...bars.map((b) => b.startBeat + b.durationBeats)) : 0,
    measureBeats
  );
  const measureCount = Math.max(1, Math.ceil(totalNotes / measureBeats - 1e-9));

  const header =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" ' +
    '"http://www.musicxml.org/dtds/partwise.dtd">\n' +
    '<score-partwise version="4.0">' +
    `<work><work-title>${escapeXml(project.title || 'Sonora Score')}</work-title></work>` +
    '<identification><encoding>' +
    `<software>${escapeXml(options.software ?? 'Sonora Studio')}</software>` +
    `<encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date>` +
    '</encoding></identification>' +
    `<part-list>${tracks
      .map(
        (t, i) =>
          `<score-part id="P${i + 1}"><part-name>${escapeXml(t.name)}</part-name></score-part>`
      )
      .join('')}</part-list>`;

  const parts = tracks.map((track, partIndex) => {
    const trackBars = splitNotesAtBarlines(track.notes, measureBeats, grid);
    const measures: string[] = [];

    for (let barIndex = 0; barIndex < measureCount; barIndex += 1) {
      const barStart = barIndex * measureBeats;
      const barEnd = barStart + measureBeats;
      const inBar = trackBars.filter(
        (b) => b.startBeat >= barStart - 1e-9 && b.startBeat < barEnd - 1e-9
      );

      let cursor = barStart;
      let body = '';

      for (const seg of inBar) {
        const gap = seg.startBeat - cursor;
        if (gap > 1e-6) body += restToXml(quantize(gap, grid) || gap, divisions);
        body += noteToXml(seg, divisions);
        cursor = seg.startBeat + seg.durationBeats;
      }

      const tail = barEnd - cursor;
      if (tail > 1e-6) body += restToXml(tail, divisions);

      measures.push(
        `<measure number="${barIndex + 1}">` +
          (barIndex === 0 ? attributesXml(project, track, divisions, ts) : '') +
          body +
          '</measure>'
      );
    }

    return `<part id="P${partIndex + 1}">${measures.join('')}</part>`;
  });

  return `${header}${parts.join('')}</score-partwise>\n`;
}

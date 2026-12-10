import { INSTRUMENT_MAP, mapGmProgramToInstrument } from '../data/instruments';
import { InstrumentId, KeySignature, NoteEvent, ScoreProject, TimeSignature, Track } from '../types/music';
import { createId } from './musicTheory';

const TRACK_PALETTE = [
  '#f59e0b',
  '#38bdf8',
  '#fb7185',
  '#34d399',
  '#a78bfa',
  '#f97316',
  '#2dd4bf',
  '#f472b6',
];

function readU16(view: DataView, offset: number): number {
  return view.getUint16(offset, false);
}

function readU32(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function readVlq(bytes: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let value = 0;
  let idx = offset;
  for (let i = 0; i < 4 && idx < bytes.length; i++) {
    const b = bytes[idx++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, nextOffset: idx };
}

function writeVlq(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const out = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    out.push((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return out.reverse();
}

function keyFifthsToKeySignature(sf: number, mi: number): KeySignature {
  const signedSf = sf > 127 ? sf - 256 : sf;
  const majorTonic = ((signedSf * 7) % 12 + 12) % 12;
  if (mi === 1) {
    return { tonic: (majorTonic + 9) % 12, mode: 'minor' };
  }
  return { tonic: majorTonic, mode: 'major' };
}

function decodeAscii(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return Array.from(bytes)
      .map((c) => String.fromCharCode(c))
      .join('')
      .trim();
  }
}

export function parseMidiFile(buffer: ArrayBuffer, fileName = '导入 MIDI 乐谱'): ScoreProject {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.length < 14 || decodeAscii(bytes.subarray(0, 4)) !== 'MThd') {
    throw new Error('不是有效的标准 MIDI (.mid) 文件');
  }

  const headerLen = readU32(view, 4);
  const numTracks = readU16(view, 10);
  const division = readU16(view, 12);
  const ppq = (division & 0x8000) === 0 ? Math.max(1, division) : 480;

  let offset = 8 + headerLen;
  let bpm = 120;
  let timeSignature: TimeSignature = { numerator: 4, denominator: 4 };
  let keySignature: KeySignature = { tonic: 0, mode: 'major' };

  interface RawChannelTrack {
    name: string;
    channel: number;
    program: number;
    notes: NoteEvent[];
  }

  const collectedTracks: RawChannelTrack[] = [];

  for (let t = 0; t < numTracks && offset + 8 <= bytes.length; t++) {
    const chunkId = decodeAscii(bytes.subarray(offset, offset + 4));
    const chunkLen = readU32(view, offset + 4);
    offset += 8;
    const chunkEnd = Math.min(bytes.length, offset + chunkLen);

    if (chunkId !== 'MTrk') {
      offset = chunkEnd;
      continue;
    }

    let pos = offset;
    let tick = 0;
    let runningStatus = 0;
    let trackName = '';

    const channelPrograms = new Map<number, number>();
    const activeNotes = new Map<string, { startTick: number; velocity: number }[]>();
    const notesByChannel = new Map<number, NoteEvent[]>();

    while (pos < chunkEnd) {
      const vlq = readVlq(bytes, pos);
      tick += vlq.value;
      pos = vlq.nextOffset;
      if (pos >= chunkEnd) break;

      let status = bytes[pos];
      if (status < 0x80) {
        status = runningStatus;
      } else {
        pos++;
        if (status < 0xf0) runningStatus = status;
      }

      if (status === 0xff) {
        // Meta event
        if (pos >= chunkEnd) break;
        const metaType = bytes[pos++];
        const lenRes = readVlq(bytes, pos);
        pos = lenRes.nextOffset;
        const data = bytes.subarray(pos, Math.min(chunkEnd, pos + lenRes.value));
        pos += lenRes.value;

        if (metaType === 0x03 && data.length > 0 && !trackName) {
          trackName = decodeAscii(data);
        } else if (metaType === 0x51 && data.length === 3) {
          const microPerBeat = (data[0] << 16) | (data[1] << 8) | data[2];
          if (microPerBeat > 0) {
            bpm = Math.round(Math.max(40, Math.min(240, 60_000_000 / microPerBeat)));
          }
        } else if (metaType === 0x58 && data.length >= 2) {
          timeSignature = {
            numerator: Math.max(2, Math.min(12, data[0])),
            denominator: Math.pow(2, data[1]),
          };
        } else if (metaType === 0x59 && data.length >= 2) {
          keySignature = keyFifthsToKeySignature(data[0], data[1]);
        } else if (metaType === 0x2f) {
          break;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        const lenRes = readVlq(bytes, pos);
        pos = lenRes.nextOffset + lenRes.value;
      } else {
        const type = status & 0xf0;
        const channel = status & 0x0f;

        if (type === 0xc0) {
          const program = bytes[pos++] ?? 0;
          channelPrograms.set(channel, program);
        } else if (type === 0xd0) {
          pos += 1;
        } else if (type === 0x90 || type === 0x80) {
          const midi = bytes[pos++] ?? 60;
          const vel = bytes[pos++] ?? 0;
          const noteKey = `${channel}:${midi}`;

          if (type === 0x90 && vel > 0) {
            const stack = activeNotes.get(noteKey) ?? [];
            stack.push({ startTick: tick, velocity: Math.max(0.08, vel / 127) });
            activeNotes.set(noteKey, stack);
          } else {
            const stack = activeNotes.get(noteKey);
            if (stack && stack.length > 0) {
              const started = stack.shift()!;
              const startBeat = Math.round((started.startTick / ppq) * 1000) / 1000;
              const durationBeats = Math.max(
                0.125,
                Math.round(((tick - started.startTick) / ppq) * 1000) / 1000
              );
              const list = notesByChannel.get(channel) ?? [];
              list.push({
                id: createId('n'),
                midi,
                startBeat,
                durationBeats,
                velocity: started.velocity,
              });
              notesByChannel.set(channel, list);
            }
          }
        } else if (type === 0xa0 || type === 0xb0 || type === 0xe0) {
          pos += 2;
        } else {
          break;
        }
      }
    }

    // Flush any unclosed notes
    for (const [noteKey, stack] of activeNotes.entries()) {
      const [chStr, midiStr] = noteKey.split(':');
      const channel = Number(chStr);
      const midi = Number(midiStr);
      const list = notesByChannel.get(channel) ?? [];
      for (const started of stack) {
        list.push({
          id: createId('n'),
          midi,
          startBeat: Math.round((started.startTick / ppq) * 1000) / 1000,
          durationBeats: 0.5,
          velocity: started.velocity,
        });
      }
      notesByChannel.set(channel, list);
    }

    for (const [channel, notes] of notesByChannel.entries()) {
      if (notes.length === 0) continue;
      notes.sort((a, b) => a.startBeat - b.startBeat || a.midi - b.midi);
      collectedTracks.push({
        name: trackName,
        channel,
        program: channelPrograms.get(channel) ?? 0,
        notes,
      });
    }

    offset = chunkEnd;
  }

  const tracks: Track[] = collectedTracks.map((raw, idx) => {
    const isDrum = raw.channel === 9;
    const instrument: InstrumentId = mapGmProgramToInstrument(raw.program, isDrum);
    const instDef = INSTRUMENT_MAP[instrument];
    return {
      id: createId('trk'),
      name: raw.name || `${instDef.name} ${idx + 1}`,
      instrument,
      color: TRACK_PALETTE[idx % TRACK_PALETTE.length],
      volume: isDrum ? 0.78 : 0.82,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: raw.notes,
    };
  });

  if (tracks.length === 0) {
    tracks.push({
      id: createId('trk'),
      name: '音乐会三角钢琴',
      instrument: 'grand_piano',
      color: TRACK_PALETTE[0],
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      transpose: 0,
      notes: [],
    });
  }

  const cleanTitle = fileName.replace(/\.(mid|midi)$/i, '');
  return {
    id: createId('proj'),
    title: cleanTitle || '导入的 MIDI 作品',
    subtitle: `标准 MIDI 导入 · ${tracks.length} 轨道`,
    bpm,
    timeSignature,
    keySignature,
    tracks,
  };
}

function makeChunk(tag: string, payload: number[]): number[] {
  const len = payload.length;
  return [
    tag.charCodeAt(0),
    tag.charCodeAt(1),
    tag.charCodeAt(2),
    tag.charCodeAt(3),
    (len >>> 24) & 0xff,
    (len >>> 16) & 0xff,
    (len >>> 8) & 0xff,
    len & 0xff,
    ...payload,
  ];
}

export function exportScoreToMidi(project: ScoreProject): Uint8Array {
  const ppq = 480;
  const tracksCount = project.tracks.length + 1;
  const header = makeChunk('MThd', [
    0x00,
    0x01, // Format 1
    (tracksCount >>> 8) & 0xff,
    tracksCount & 0xff,
    (ppq >>> 8) & 0xff,
    ppq & 0xff,
  ]);

  // Conductor track: tempo & time signature
  const microPerBeat = Math.round(60_000_000 / Math.max(40, Math.min(240, project.bpm)));
  const denomPow = Math.max(0, Math.round(Math.log2(project.timeSignature.denominator || 4)));
  const conductorData: number[] = [
    0x00,
    0xff,
    0x51,
    0x03,
    (microPerBeat >>> 16) & 0xff,
    (microPerBeat >>> 8) & 0xff,
    microPerBeat & 0xff,
    0x00,
    0xff,
    0x58,
    0x04,
    project.timeSignature.numerator,
    denomPow,
    24,
    8,
    0x00,
    0xff,
    0x2f,
    0x00,
  ];

  const allChunks: number[] = [...header, ...makeChunk('MTrk', conductorData)];

  let nextMelodicChannel = 0;

  for (const track of project.tracks) {
    const inst = INSTRUMENT_MAP[track.instrument];
    const isDrum = Boolean(inst?.isPercussion);
    let channel = 9;
    if (!isDrum) {
      if (nextMelodicChannel === 9) nextMelodicChannel = 10;
      channel = nextMelodicChannel % 16;
      nextMelodicChannel = (nextMelodicChannel + 1) % 16;
    }

    const events: { tick: number; priority: number; data: number[] }[] = [];

    // Track Name meta event
    const nameBytes = Array.from(new TextEncoder().encode(track.name));
    events.push({
      tick: 0,
      priority: 0,
      data: [0xff, 0x03, ...writeVlq(nameBytes.length), ...nameBytes],
    });

    // Program change for melodic tracks
    if (!isDrum) {
      events.push({
        tick: 0,
        priority: 1,
        data: [0xc0 | channel, Math.min(127, Math.max(0, inst?.gmProgram ?? 0))],
      });
    }

    // Track Volume CC7
    events.push({
      tick: 0,
      priority: 2,
      data: [0xb0 | channel, 7, Math.round(Math.max(0, Math.min(1, track.volume)) * 127)],
    });

    for (const note of track.notes) {
      const startTick = Math.max(0, Math.round(note.startBeat * ppq));
      const endTick = Math.max(startTick + 12, Math.round((note.startBeat + note.durationBeats) * ppq));
      const pitch = Math.max(0, Math.min(127, Math.round(note.midi + (isDrum ? 0 : track.transpose))));
      const velocity = Math.max(10, Math.min(127, Math.round(note.velocity * 127)));

      events.push({
        tick: startTick,
        priority: 4,
        data: [0x90 | channel, pitch, velocity],
      });
      events.push({
        tick: endTick,
        priority: 3, // Note off before simultaneous note on
        data: [0x80 | channel, pitch, 0],
      });
    }

    events.sort((a, b) => a.tick - b.tick || a.priority - b.priority);

    const trackPayload: number[] = [];
    let lastTick = 0;
    for (const ev of events) {
      const delta = Math.max(0, ev.tick - lastTick);
      lastTick = ev.tick;
      trackPayload.push(...writeVlq(delta), ...ev.data);
    }
    trackPayload.push(0x00, 0xff, 0x2f, 0x00);

    allChunks.push(...makeChunk('MTrk', trackPayload));
  }

  return new Uint8Array(allChunks);
}

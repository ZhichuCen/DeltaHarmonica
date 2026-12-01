export const KEYS = ["Z", "X", "C", "V", "B", "N", "M", ","] as const;
export const LEVELS = ["入门", "进阶", "挑战"] as const;
export type Level = (typeof LEVELS)[number];
export type Modifier = "左" | "右" | "中";

/** Times are measured in quarter-note beats from the beginning of the score. */
export interface ScoreNote {
  beat: number;
  duration: number;
  pitch: number;
}

export type Note = ScoreNote;

export interface SongSummary {
  id: string;
  title: string;
  artist: string;
  level: Level;
  bpm: number;
  beatsPerBar: number;
  totalBeats: number;
  noteCount: number;
  edition?: string;
  aliases?: string[];
}

export interface Score extends SongSummary {
  highlights?: { beat: number; label: string }[];
  source?: ChartSource;
  notes: ScoreNote[];
}

export interface Fingering {
  lane: number;
  key: (typeof KEYS)[number];
  modifiers: Modifier[];
}

/** Game mapping uses MIDI C4 = 60, octave modifiers and a semitone-up modifier. */
export const MIN_PITCH = 48;
export const MAX_PITCH = 85;

const naturalPitches = [60, 62, 64, 65, 67, 69, 71, 72];
const bindings = new Map<number, Fingering>();
for (const [octave, octaveModifiers] of [[0, []], [-12, ["左"]], [12, ["右"]]] as const) {
  for (const [lane, natural] of naturalPitches.entries()) {
    for (const semitone of [0, 1]) {
      const pitch = natural + octave + semitone;
      const modifiers: Modifier[] = [...octaveModifiers];
      if (semitone) modifiers.push("中");
      // Prefer an unmodified natural note, including the comma key for high C.
      const previous = bindings.get(pitch);
      if (!previous || modifiers.length < previous.modifiers.length) {
        bindings.set(pitch, { lane, key: KEYS[lane], modifiers });
      }
    }
  }
}

export function keyForPitch(pitch: number): Fingering {
  const binding = bindings.get(pitch);
  if (!binding) throw new RangeError(`口琴 MIDI 音高必须为 ${MIN_PITCH} 至 ${MAX_PITCH} 之间的整数`);
  return binding;
}

export interface ChartSource {
  page: string;
  arranger: string;
  file: string;
  sha256: string;
  format: 'harmonica-txt' | 'midi' | 'lyre-json';
  track?: number;
  transpose?: number;
}

export type ScoreFile = Score | (Omit<Score, 'notes'> & { source: ChartSource });

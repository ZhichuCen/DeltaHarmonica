import { Midi } from "@tonejs/midi";
import { MAX_PITCH, MIN_PITCH, type ScoreNote } from "./types";

interface MidiScoreOptions {
  /** Track index after @tonejs/midi separates channels and instruments. */
  track: number;
  bpm: number;
  transpose?: number;
}

function fitOctave(pitch: number): number {
  if (pitch < MIN_PITCH) return pitch + 12 * Math.ceil((MIN_PITCH - pitch) / 12);
  if (pitch > MAX_PITCH) return pitch - 12 * Math.ceil((pitch - MAX_PITCH) / 12);
  return pitch;
}

export function parseMidiScore(bytes: Uint8Array, { track, bpm, transpose = 0 }: MidiScoreOptions): {
  notes: ScoreNote[];
  totalBeats: number;
} {
  if (!Number.isFinite(bpm) || bpm <= 0) throw new Error("MIDI 基准速度无效");
  if (!Number.isInteger(transpose) || Math.abs(transpose) > 127) throw new Error("MIDI 移调无效");
  const midi = new Midi(bytes);
  const selected = midi.tracks[track];
  if (!selected || !Number.isInteger(track)) throw new Error("MIDI 中找不到指定旋律轨");

  // Retain the upper voice of a chord. For doubled notes, keep the longer one.
  const byOnset = new Map<number, (typeof selected.notes)[number]>();
  for (const note of selected.notes) {
    if (note.durationTicks <= 0 || note.velocity <= 0) continue;
    const current = byOnset.get(note.ticks);
    if (!current || note.midi > current.midi || (note.midi === current.midi && note.durationTicks > current.durationTicks)) {
      byOnset.set(note.ticks, note);
    }
  }
  const notes: ScoreNote[] = [];
  for (const note of byOnset.values()) {
    // The MIDI header's tempo map handles changes inside both notes and rests.
    const beat = (midi.header.ticksToSeconds(note.ticks) * bpm) / 60;
    const end = (midi.header.ticksToSeconds(note.ticks + note.durationTicks) * bpm) / 60;
    if (!Number.isFinite(beat) || !Number.isFinite(end) || beat < 0 || end <= beat) {
      throw new Error("MIDI 旋律轨包含无效时值");
    }
    const previous = notes.at(-1);
    if (previous) previous.duration = Math.min(previous.duration, beat - previous.beat);
    notes.push({ beat, duration: end - beat, pitch: fitOctave(note.midi + transpose) });
  }

  const last = notes.at(-1);
  if (!last) throw new Error("MIDI 旋律轨没有可演奏的音符");
  // Empty trailing bars in the file do not extend the selected melody.
  return { notes, totalBeats: last.beat + last.duration };
}

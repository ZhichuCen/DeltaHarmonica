import { MAX_PITCH, MIN_PITCH, type ScoreNote } from './types'

const keyRows = ['ZXCVBNM', 'ASDFGHJ', 'QWERTYU']
const scale = [0, 2, 4, 5, 7, 9, 11]
const pitches = new Map(keyRows.flatMap((row, octave) =>
  [...row].map((key, degree) => [key, 48 + octave * 12 + scale[degree]] as const)))

export function parseLyreScore(text: string, { bpm, transpose = 0 }: { bpm: number; transpose?: number }): {
  notes: ScoreNote[]; totalBeats: number
} {
  const chart = JSON.parse(text)
  if (chart?.type !== 'midi' || typeof chart.notes !== 'string') throw new Error('原琴曲谱格式无效')
  const ticks = Number(chart.ticks ?? 480)
  let tempo = Number(chart.bpm)
  if (!Number.isSafeInteger(ticks) || ticks <= 0 || !Number.isFinite(tempo) || tempo <= 0 ||
      !Number.isFinite(bpm) || bpm <= 0 || !Number.isInteger(transpose) || Math.abs(transpose) > 127) {
    throw new Error('原琴曲谱的速度、时基或移调无效')
  }

  let beat = 0
  const held = new Map<string, number>()
  const attacks = new Map<number, ScoreNote>()
  for (const part of chart.notes.split('|')) {
    const token = part.trim()
    if (!token) continue
    if (token.startsWith('*')) {
      tempo = Number(token.slice(1))
      if (!(Number.isFinite(tempo) && tempo > 0)) throw new Error('原琴曲谱的变速标记无效')
      continue
    }
    const match = /^([DU])([A-Z@]+)(\d+)$/.exec(token)
    if (!match) throw new Error('原琴曲谱的按键事件无效')
    const delta = Number(match[3])
    if (!Number.isSafeInteger(delta)) throw new Error('原琴曲谱时值无效')
    beat += (delta / ticks) * (bpm / tempo)
    if (!Number.isFinite(beat)) throw new Error('原琴曲谱时长无效')
    for (const key of match[2]) {
      if (key === '@') continue
      const pitch = pitches.get(key)
      if (pitch === undefined) throw new Error('原琴曲谱含有未知键位')
      if (match[1] === 'D') {
        if (held.has(key)) throw new Error('原琴曲谱有重复起音')
        held.set(key, beat)
        continue
      }
      const start = held.get(key)
      if (start === undefined || beat <= start) throw new Error('原琴曲谱音符时值无效')
      held.delete(key)
      const highest = attacks.get(start)
      if (!highest || pitch > highest.pitch) attacks.set(start, { beat: start, duration: beat - start, pitch })
    }
  }
  if (held.size || !attacks.size) throw new Error('原琴曲谱缺少完整音符')

  // A new bass pulse under a held melody note must not interrupt that melody.
  const notes: ScoreNote[] = []
  for (const note of [...attacks.values()].sort((a, b) => a.beat - b.beat)) {
    const previous = notes.at(-1)
    if (previous && note.beat < previous.beat + previous.duration - 1e-7) {
      if (note.pitch < previous.pitch) continue
      previous.duration = note.beat - previous.beat
    }
    notes.push(note)
  }
  for (const note of notes) {
    note.pitch += transpose
    while (note.pitch < MIN_PITCH) note.pitch += 12
    while (note.pitch > MAX_PITCH) note.pitch -= 12
  }
  return { notes, totalBeats: beat }
}

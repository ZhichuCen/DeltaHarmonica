import { MAX_PITCH, MIN_PITCH, type ScoreNote } from './types'

const degrees = [0, 2, 4, 5, 7, 9, 11]
const brackets: Record<string, string> = { '(': ')', '（': '）', '【': '】' }

/**
 * Read legacy numbered TXT or a HarmonicaPlayer/1 document, in quarter-note beats.
 * Its @gap describes key release timing on a physical keyboard. It does not change the score's beats.
 */
export function parseNumberScore(text: string): { notes: ScoreNote[]; totalBeats: number } {
  const source = text.replace(/\r\n?/g, '\n')
  function fail(at: number, message: string): never {
    const preceding = source.slice(0, at)
    const line = preceding.split('\n').length
    const column = at - preceding.lastIndexOf('\n')
    throw new Error(`第 ${line} 行第 ${column} 列：${message}`)
  }

  let i = source.search(/\S/)
  if (i < 0) fail(0, '曲谱为空')
  if (source[i] === '@') {
    const headers = new Map<string, string>()
    const headerStart = i
    while (i < source.length) {
      let end = source.indexOf('\n', i)
      if (end < 0) end = source.length
      const line = source.slice(i, end).trim()
      if (!line) { i = end + 1; break }
      const field = /^@([a-z][\w-]*)=(.*)$/i.exec(line)
      if (!field) fail(i, '文件头须为 @字段=值，正文前须留一空行')
      const name = field[1].toLowerCase()
      if (headers.has(name)) fail(i, `重复的文件头 @${name}`)
      headers.set(name, field[2].trim())
      i = end + 1
    }
    if (headers.get('format') !== 'HarmonicaPlayer/1') fail(headerStart, '文件头须指定 @format=HarmonicaPlayer/1')
    const bpm = headers.get('bpm') ?? ''
    if (!/^\d+$/.test(bpm) || +bpm < 20 || +bpm > 300) fail(headerStart, '@bpm 须为 20 到 300 的整数')
    const gap = headers.get('gap')
    if (gap !== undefined && (!/^\d+$/.test(gap) || +gap < 10 || +gap > 5000)) fail(headerStart, '@gap 须为 10 到 5000 的整数')
  }

  const notes: ScoreNote[] = []
  let totalBeats = 0
  let eventCount = 0
  let group: { close: string; octave: number; start: number; firstEvent: number } | undefined
  let pending: { pitch: number | null; duration: number; cuts: number; dotted: boolean; extended: boolean; exact: boolean } | undefined

  function flush() {
    if (!pending) return
    if (pending.pitch !== null) notes.push({ beat: totalBeats, duration: pending.duration, pitch: pending.pitch })
    totalBeats += pending.duration
    pending = undefined
  }

  function append(pitch: number | null) {
    flush()
    if (pitch !== null && (pitch < MIN_PITCH || pitch > MAX_PITCH)) fail(i, '超出口琴音域')
    pending = { pitch, duration: 1, cuts: 0, dotted: false, extended: false, exact: false }
    ++eventCount
  }

  // A closing bracket leaves the last event pending: its duration can continue outside the group.
  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) { i++; continue }
    if (ch === '|' || ch === '｜') {
      flush()
    } else if (brackets[ch]) {
      if (group) fail(i, '音区不能嵌套，双高音只支持【【1】】')
      if (source.startsWith('【【1】】', i)) {
        append(84)
        i += '【【1】】'.length
        continue
      }
      flush()
      group = { close: brackets[ch], octave: ch === '【' ? 1 : -1, start: i, firstEvent: eventCount }
    } else if ('）)】'.includes(ch)) {
      if (!group || group.close !== ch) fail(i, '音区括号不匹配')
      if (group.firstEvent === eventCount) fail(i, '音区缺少音符')
      group = undefined
    } else if (ch === '#' || /^[0-7]$/.test(ch)) {
      const sharp = ch === '#'
      if (sharp) {
        const sharpAt = i++
        while (i < source.length && /\s/.test(source[i])) i++
        if (!/^[1-7]$/.test(source[i] ?? '')) fail(sharpAt, '# 后须有同一音区内的音符 1 到 7')
      }
      const degree = Number(source[i])
      append(degree === 0 ? null : 60 + 12 * (group?.octave ?? 0) + degrees[degree - 1] + Number(sharp))
    } else if (':_.—-'.includes(ch)) {
      if (!pending) fail(i, '时值符须跟在音符或休止后，不能跨小节')
      if (pending.exact) fail(i, '显式拍数不能与其他时值符混用')
      if (ch === ':') {
        if (pending.cuts || pending.dotted || pending.extended) fail(i, '显式拍数不能与其他时值符混用')
        const start = ++i
        while (i < source.length && /[\d.]/.test(source[i])) i++
        const value = source.slice(start, i)
        if (!/^\d+(?:\.\d+)?$/.test(value) || !(+value > 0 && +value <= 64)) fail(start, '拍数须大于 0 且不超过 64')
        pending.duration = Number(value)
        pending.exact = true
        continue
      }
      if (ch === '_') {
        if (pending.cuts >= 2 || pending.dotted || pending.extended) fail(i, '减时线最多两条，并须写在附点与延长符之前')
        pending.duration /= 2
        pending.cuts++
      } else if (ch === '.') {
        if (pending.dotted || pending.extended) fail(i, '只支持一个附点，并须写在延长符之前')
        pending.duration *= 1.5
        pending.dotted = true
      } else {
        pending.duration++
        pending.extended = true
        if (pending.duration > 64) fail(i, '单个音符或休止不能超过 64 拍')
      }
    } else {
      fail(i, `不支持的谱面字符“${ch}”`)
    }
    i++
  }
  if (group) fail(group.start, `音区缺少结束括号 ${group.close}`)
  if (!eventCount) fail(source.length, '正文缺少音符或休止')
  flush()
  return { notes, totalBeats }
}

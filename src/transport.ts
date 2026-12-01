import type { Score } from './types'

const allowedRates = [0.5, 0.75, 1, 1.25, 1.5]
const lookAheadSeconds = 0.18
const schedulerIntervalMs = 35

interface Voice {
  oscillator: OscillatorNode
  envelope: GainNode
}

export class Transport {
  readonly endBeat: number
  private readonly score: Score
  private readonly notes: Score['notes']
  private readonly endThroughIndex: number[]
  private context?: AudioContext
  private output?: GainNode
  private reeds?: PeriodicWave
  private readonly voices = new Set<Voice>()
  private timer?: number
  private timerWindow: Window = window
  private position = 0
  private anchorTime = 0
  private speed = 1
  private silent = false
  private active = false
  private disposed = false
  private activation = 0
  private needsCountIn = true
  private entryBeat = 0
  private nextNote = 0
  private nextCount = 0

  constructor(score: Score) {
    this.score = score
    this.notes = [...score.notes].sort((a, b) => a.beat - b.beat)
    let end = 0
    this.endThroughIndex = this.notes.map(note => {
      end = Math.max(end, note.beat + note.duration)
      return end
    })
    this.endBeat = Math.max(end, score.totalBeats)
  }

  get rate() { return this.speed }
  get muted() { return this.silent }
  get startBeat() { return this.entryBeat }
  get countInRemaining() { return Math.max(0, this.entryBeat - this.beat) }
  get playing() {
    if (this.active && this.beat >= this.endBeat) this.finish()
    return this.active
  }
  get beat() {
    if (!this.active || !this.context) return this.position
    return Math.min(this.endBeat, this.position + (this.context.currentTime - this.anchorTime) / this.secondsPerBeat)
  }
  private get secondsPerBeat() { return 60 / (this.score.bpm * this.speed) }

  async play(): Promise<void> {
    if (this.disposed || this.playing || !this.endBeat) return
    const activation = ++this.activation
    if (!this.context) {
      this.context = new AudioContext()
      this.output = this.context.createGain()
      this.output.gain.value = this.silent ? 0 : 1
      this.output.connect(this.context.destination)
      const overtones = new Float32Array([0, 1, 0.37, 0.26, 0.10, 0.07, 0.04])
      this.reeds = this.context.createPeriodicWave(new Float32Array(overtones.length), overtones)
    }
    // iOS needs resume() to originate in the user's Play gesture.
    if (this.context.state !== 'running') await this.context.resume()
    if (this.disposed || activation !== this.activation) return
    if (this.position >= this.endBeat) {
      this.entryBeat = 0
      this.needsCountIn = true
    }
    if (this.needsCountIn) this.position = this.entryBeat - this.score.beatsPerBar
    this.needsCountIn = false
    this.active = true
    this.align(this.position)
    this.startTimer()
  }

  async startAt(beat: number): Promise<void> {
    if (this.disposed || !Number.isFinite(beat) || beat < 0 || beat >= this.endBeat) return
    this.pause()
    // A tempo-map conversion can put a nominal beat a few microseconds after its attack.
    const onset = this.notes.find(note => Math.abs(note.beat - beat) < 0.0001)?.beat ?? beat
    this.entryBeat = onset
    this.position = onset
    this.needsCountIn = true
    await this.play()
  }

  pause() {
    ++this.activation
    if (!this.active) return
    this.position = this.beat
    this.active = false
    this.stopTimer()
    this.stopVoices()
  }

  seek(beat: number) {
    if (!Number.isFinite(beat) || this.disposed) return
    const target = Math.max(0, Math.min(this.endBeat, beat))
    this.entryBeat = 0
    this.needsCountIn = target === 0
    if (!this.active) {
      this.position = target
      return
    }
    this.stopVoices()
    if (target >= this.endBeat) { this.finish(); return }
    this.align(this.needsCountIn ? -this.score.beatsPerBar : target)
    this.needsCountIn = false
  }

  setRate(rate: number) {
    if (!allowedRates.includes(rate) || rate === this.speed || this.disposed) return
    const position = this.beat
    this.speed = rate
    if (this.active) {
      this.stopVoices()
      this.align(position)
    }
  }

  setMuted(muted: boolean) {
    if (this.disposed) return
    this.silent = muted
    if (this.context && this.output) {
      const now = this.context.currentTime
      this.output.gain.cancelScheduledValues(now)
      this.output.gain.setTargetAtTime(muted ? 0 : 1, now, 0.003)
    }
  }

  // The visible Document PiP window keeps scheduling when its opener is in the background.
  setSchedulerWindow(win: Window) {
    if (this.disposed || win === this.timerWindow) return
    this.stopTimer()
    this.timerWindow = win
    if (this.playing) {
      this.schedule()
      this.startTimer()
    }
  }

  dispose() {
    this.pause()
    this.disposed = true
    this.output?.disconnect()
    if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {})
  }

  // Re-anchor after a seek or tempo change. Include all notes that are still sounding.
  private align(beat: number) {
    this.position = beat
    this.anchorTime = this.context!.currentTime
    this.nextCount = Math.ceil(beat - this.entryBeat)
    let low = 0, high = this.notes.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (this.endThroughIndex[middle] <= beat) low = middle + 1
      else high = middle
    }
    this.nextNote = low
    this.schedule()
  }

  private schedule() {
    if (!this.active || !this.context) return
    const now = this.context.currentTime
    const currentBeat = this.beat
    if (currentBeat >= this.endBeat) { this.finish(); return }
    const secondsPerBeat = this.secondsPerBeat
    const horizon = currentBeat + lookAheadSeconds / secondsPerBeat
    const timeAt = (beat: number) => this.anchorTime + (beat - this.position) * secondsPerBeat
    while (this.nextCount < 0 && this.entryBeat + this.nextCount <= horizon) {
      const start = timeAt(this.entryBeat + this.nextCount)
      if (start + 0.05 > now) {
        const accent = this.nextCount === -this.score.beatsPerBar
        this.sound(accent ? 1160 : 820, Math.max(now, start), Math.max(now, start) + 0.045, true)
      }
      ++this.nextCount
    }
    while (this.nextNote < this.notes.length) {
      const note = this.notes[this.nextNote]
      if (note.beat > horizon) break
      const end = timeAt(note.beat + note.duration)
      if (note.beat >= this.entryBeat && end > now) {
        this.sound(440 * 2 ** ((note.pitch - 69) / 12), Math.max(now, timeAt(note.beat)), end, false)
      }
      ++this.nextNote
    }
  }

  private sound(frequency: number, start: number, end: number, click: boolean) {
    const ctx = this.context!
    const oscillator = ctx.createOscillator()
    const envelope = ctx.createGain()
    oscillator.frequency.value = frequency
    if (click) oscillator.type = 'sine'
    else oscillator.setPeriodicWave(this.reeds!)
    const length = end - start
    const attack = Math.min(click ? 0.002 : 0.009, length / 3)
    const release = Math.min(click ? 0.035 : 0.028, length / 3)
    const level = click ? 0.15 : 0.2
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(level, start + attack)
    envelope.gain.setValueAtTime(level, end - release)
    envelope.gain.linearRampToValueAtTime(0, end)
    oscillator.connect(envelope)
    envelope.connect(this.output!)
    const voice = { oscillator, envelope }
    this.voices.add(voice)
    oscillator.onended = () => {
      oscillator.disconnect()
      envelope.disconnect()
      this.voices.delete(voice)
    }
    oscillator.start(start)
    oscillator.stop(end)
  }

  private stopVoices() {
    for (const { oscillator, envelope } of this.voices) {
      envelope.disconnect()
      oscillator.stop()
    }
    this.voices.clear()
  }

  private finish() {
    this.position = this.endBeat
    this.active = false
    this.stopTimer()
  }

  private stopTimer() {
    if (this.timer !== undefined) this.timerWindow.clearInterval(this.timer)
    this.timer = undefined
  }

  private startTimer() {
    this.timer = this.timerWindow.setInterval(() => this.schedule(), schedulerIntervalMs)
  }
}

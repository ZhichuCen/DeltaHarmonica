import { keyForPitch, type Score } from './types'

type Tile = ReturnType<typeof keyForPitch> & { beat: number; end: number }

const laneCount = 8
const colors = {
  natural: { fill: '#eec187', tail: '#966a3d' },
  modified: { fill: '#a0d6c6', tail: '#507c70' },
}

export class Waterfall {
  private readonly ctx: CanvasRenderingContext2D
  private readonly tiles: Tile[]
  private readonly endThroughIndex: number[]
  private readonly meter: number
  private readonly resizeObserver: ResizeObserver
  private width = 0
  private height = 0
  private scale = 0
  private lastBeat = 0
  private disposed = false

  constructor(private readonly canvas: HTMLCanvasElement, score: Score) {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('浏览器无法显示动态谱面')
    this.ctx = ctx
    this.meter = score.beatsPerBar
    this.tiles = [...score.notes].sort((a, b) => a.beat - b.beat).map(note => ({
      ...keyForPitch(note.pitch),
      beat: note.beat,
      end: note.beat + note.duration,
    }))
    let end = 0
    this.endThroughIndex = this.tiles.map(tile => {
      end = Math.max(end, tile.end)
      return end
    })
    this.resizeObserver = new ResizeObserver(() => this.draw(this.lastBeat))
    this.resizeObserver.observe(canvas)
    this.draw(0)
  }

  draw(beat: number) {
    if (this.disposed || !Number.isFinite(beat)) return
    this.lastBeat = beat
    // Geometry and pixel density may both change when the canvas is adopted by a PiP document.
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    if (w <= 0 || h <= 0) return
    const dpr = Math.min(3, this.canvas.ownerDocument.defaultView?.devicePixelRatio || 1)
    if (w !== this.width || h !== this.height || dpr !== this.scale) {
      this.width = w
      this.height = h
      this.scale = dpr
      this.canvas.width = Math.round(w * dpr)
      this.canvas.height = Math.round(h * dpr)
      this.ctx.setTransform(this.canvas.width / w, 0, 0, this.canvas.height / h, 0, 0)
    }
    const ctx = this.ctx
    const laneWidth = w / laneCount
    const lineY = h - Math.min(9, Math.max(3, h * 0.04))
    const visibleBeats = Math.max(3, Math.min(8, lineY / 49))
    const beatHeight = lineY / visibleBeats
    ctx.fillStyle = '#111815'
    ctx.fillRect(0, 0, w, h)
    for (let lane = 1; lane < laneCount; lane += 2) {
      ctx.fillStyle = '#151d19'
      ctx.fillRect(lane * laneWidth, 0, laneWidth, h)
    }
    ctx.fillStyle = '#2b3730'
    for (let lane = 1; lane < laneCount; lane++) {
      ctx.fillRect(Math.floor(lane * laneWidth), 0, 1, h)
    }
    for (let tick = Math.ceil(beat); tick <= beat + visibleBeats; tick++) {
      ctx.fillStyle = tick % this.meter === 0 ? '#3b4840' : '#26322b'
      ctx.fillRect(0, Math.round(lineY - (tick - beat) * beatHeight), w, 1)
    }

    // Seek past expired notes while retaining long holds that cross the playhead.
    let low = 0, high = this.tiles.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (this.endThroughIndex[middle] <= beat) low = middle + 1
      else high = middle
    }
    for (let i = low; i < this.tiles.length; i++) {
      const tile = this.tiles[i]
      if (tile.beat > beat + visibleBeats) break
      if (tile.end <= beat) continue
      const head = lineY - (tile.beat - beat) * beatHeight
      const tail = lineY - (tile.end - beat) * beatHeight
      this.drawTile(tile, head, tail, laneWidth, lineY)
    }
    ctx.fillStyle = 'rgba(239,194,127,0.12)'
    ctx.fillRect(0, lineY - 3, w, 5)
    ctx.fillStyle = '#f0c789'
    ctx.fillRect(0, Math.floor(lineY), w, 1.5)
  }

  dispose() {
    this.disposed = true
    this.resizeObserver.disconnect()
  }

  private drawTile(tile: Tile, head: number, tail: number, laneWidth: number, lineY: number) {
    const ctx = this.ctx
    const inset = Math.max(2, Math.min(11, laneWidth * 0.12))
    const width = Math.max(1, laneWidth - 2 * inset)
    const left = tile.lane * laneWidth + inset
    const palette = tile.modifiers.length ? colors.modified : colors.natural
    const capHeight = Math.min(25, Math.max(10, head - tail - 2), Math.max(14, laneWidth * 0.52))
    const bottom = Math.min(lineY, head)
    const top = Math.max(0, Math.min(head - capHeight, tail + 2))
    if (bottom <= top) return
    // The tail extends to the release beat. While held, the key label stays at the line.
    const cap = Math.min(capHeight, bottom - top)
    const stem = Math.max(3, Math.round(width * 0.34))
    const center = left + width / 2
    ctx.fillStyle = palette.tail
    ctx.fillRect(center - stem / 2, top, stem, bottom - top)
    ctx.fillStyle = palette.fill
    const y = bottom - cap
    const radius = Math.min(4, cap / 2, width / 2)
    ctx.beginPath()
    ctx.roundRect(left, y, width, cap, radius)
    ctx.fill()
    if (cap < 9 || width < 12) return
    const label = tile.modifiers.length ? tile.modifiers.join('') + '·' + tile.key : tile.key
    const size = Math.min(16, cap * 0.78, tile.modifiers.length ? width * 0.3 : width * 0.65)
    ctx.font = 'bold ' + size + 'px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#18221b'
    ctx.fillText(label, center, y + cap / 2 + 0.5, width - 3)
  }
}

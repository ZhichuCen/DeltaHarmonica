import { icon } from './icons'
import { escapeHTML as esc, formatTime, readPreference, savePreference } from './shared'
import { KEYS, keyForPitch, type Score } from './types'
import { Transport } from './transport'
import { Waterfall } from './waterfall'
import './highlight.css'

interface DocumentPiP { requestWindow(options: {width: number, height: number}): Promise<Window> }
const speeds = [0.5, 0.75, 1, 1.25, 1.5]

function copyPlayerStyles(target: Document) {
  // The PiP document can open offline, outside the app service worker's scope.
  // Use the rules already applied to the player so its first frame is styled.
  for (const sheet of document.styleSheets) {
    if (sheet.disabled || (sheet.href && new URL(sheet.href).origin !== location.origin)) continue
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch (error) {
      // An extension or a cross-origin redirect can make an individual sheet opaque.
      if (error instanceof DOMException && error.name === 'SecurityError') continue
      throw error
    }
    const style = target.createElement('style')
    style.media = sheet.media.mediaText
    style.textContent = Array.from(rules, rule => rule.cssText).join('\n')
    target.head.append(style)
  }
}

export function mountPlayer(host: HTMLElement, score: Score) {
  const transport = new Transport(score)
  const highlight = score.highlights?.[0]
  const savedRate = Number(readPreference('rate'))
  if (speeds.includes(savedRate)) transport.setRate(savedRate)
  transport.setMuted(readPreference('muted') === 'true')
  const pipAPI = (window as Window & {documentPictureInPicture?: DocumentPiP}).documentPictureInPicture
  const player = document.createElement('main')
  player.className = 'player'
  player.innerHTML = `<header class="play-head">
    <a href="#" class="back-link" aria-label="返回曲谱库">${icon('back')}<span>曲谱库</span></a>
    <div class="play-title"><h1>${esc(score.title)}</h1><p>${esc(score.artist)} <span>·</span> ${score.bpm} BPM${score.source ? ` <span>·</span> <a class="src-link" href="${esc(score.source.page)}" target="_blank" rel="noopener noreferrer" title="${esc(score.source.arranger)}">谱源</a>` : ''}</p></div>
    <div class="display-controls">${pipAPI ? `<button class="tool" id="float" title="桌面置顶浮窗">${icon('pip')}<span>浮窗</span></button>` : ''}
    <button class="tool" id="full" title="全屏播放" aria-label="全屏播放">${icon('fullscreen')}</button></div></header>
    <div class="stage-info"><div class="stage-actions"><span class="stage-state"><i></i><span id="state" role="status">准备播放</span></span>
    ${highlight ? `<button type="button" class="highlight-start" id="highlight" aria-label="从高潮开始，${esc(highlight.label)}，${formatTime(highlight.beat * 60 / score.bpm)}" title="${esc(highlight.label)} · ${formatTime(highlight.beat * 60 / score.bpm)}">从高潮开始</button>` : ''}</div>
    <div class="mod-guide"><span>左 · 低八度</span><span>右 · 高八度</span><span>中 · 升半音</span></div></div>
    <div class="stage"><canvas aria-label="八轨瀑布谱，各列对应 Z X C V B N M 和逗号"></canvas>
    <div class="countdown" hidden><span>预备拍</span><b></b></div></div>
    <div class="rail-keys">${KEYS.map((k,i)=>`<div><strong>${k}</strong><small>${i === 7 ? '高 1' : i+1}</small></div>`).join('')}</div>
    <footer class="deck"><div class="progress"><span id="elapsed">0:00</span><input type="range" id="seek" min="0" step="0.01" aria-label="播放进度"><span>${formatTime(transport.endBeat * 60 / score.bpm)}</span></div>
    <div class="controls"><button class="tool sound" id="sound"></button><button class="tool" id="restart" aria-label="回到开头" title="回到开头">${icon('restart')}</button>
    <button class="primary-play" id="play"></button><label class="rate"><span>倍速</span><select aria-label="播放倍速">${speeds.map(s=>`<option value="${s}">${s}×</option>`).join('')}</select></label></div></footer>
    <p role="status" class="notice" hidden></p>`
  host.replaceChildren(player)
  const find = <T extends HTMLElement>(selector: string) => player.querySelector<T>(selector)!
  const canvas = find<HTMLCanvasElement>('canvas')
  let field = new Waterfall(canvas, score)
  let fieldStart = 0
  const playButton = find<HTMLButtonElement>('#play')
  const sound = find<HTMLButtonElement>('#sound')
  const state = find('#state')
  const time = find('#elapsed')
  const seek = find<HTMLInputElement>('#seek')
  const rate = find<HTMLSelectElement>('select')
  const countdown = find('.countdown')
  const digit = find('.countdown b')
  const keyElements = Array.from(player.querySelectorAll<HTMLElement>('.rail-keys > div'))
  const toast = find('.notice')
  let pip: Window | null = null
  let view: Window = window
  let animation = 0
  let disposed = false
  let scrubbing = false
  let lastState = ''
  let lastLane = -1
  let wakeLock: WakeLockSentinel | null = null
  let wakeRequest = 0
  let noticeTimer = 0
  seek.max = String(transport.endBeat)
  rate.value = String(transport.rate)

  function notice(message: string) {
    toast.textContent = message
    toast.hidden = false
    window.clearTimeout(noticeTimer)
    noticeTimer = window.setTimeout(() => toast.hidden = true, 5500)
  }

  function updateSound() {
    const muted = transport.muted
    sound.innerHTML = icon(muted ? 'mute' : 'sound') + '<span>' + (muted ? '已静音' : '参考音') + '</span>'
    sound.title = muted ? '打开参考音' : '静音'
    sound.setAttribute('aria-label', sound.title)
    sound.setAttribute('aria-pressed', String(!muted))
  }

  async function keepAwake() {
    const request = ++wakeRequest
    if (!transport.playing || document.hidden || pip || !navigator.wakeLock || wakeLock) return
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (disposed || request !== wakeRequest || !transport.playing) { await lock.release(); return }
      wakeLock = lock
      lock.onrelease = () => { if (wakeLock === lock) wakeLock = null }
    } catch { /* The OS may decline the request in power saving mode. */ }
  }

  function releaseWakeLock() {
    wakeRequest++
    if (wakeLock) { const lock = wakeLock; wakeLock = null; void lock.release().catch(() => {}) }
  }

  function noteLane(beat: number) {
    let lo = 0, hi = score.notes.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (score.notes[mid].beat <= beat) lo = mid + 1
      else hi = mid
    }
    const note = score.notes[lo - 1]
    return note && note.beat >= fieldStart && beat < note.beat + note.duration ? keyForPitch(note.pitch).lane : -1
  }

  function draw() {
    const beat = transport.beat
    const playing = transport.playing
    const remaining = transport.countInRemaining
    const progressBeat = Math.max(transport.startBeat, beat)
    const atStart = beat === 0 && transport.startBeat === 0
    const status = playing ? (remaining > 0 ? '预备拍' : '播放中') : beat >= transport.endBeat ? '播放完成' : atStart ? '准备播放' : '已暂停'
    if (lastState !== status) {
      lastState = status
      state.textContent = status
      player.classList.toggle('playing', playing)
      playButton.innerHTML = icon(playing ? 'pause' : 'play') + '<span>' + (playing ? '暂停' : beat >= transport.endBeat ? '再来一遍' : atStart ? '开始播放' : '继续播放') + '</span>'
      if (!playing) releaseWakeLock()
    }
    countdown.hidden = !(playing && remaining > 0)
    if (!countdown.hidden) digit.textContent = String(Math.ceil(remaining))
    if (fieldStart !== transport.startBeat) {
      fieldStart = transport.startBeat
      field.dispose()
      const visibleScore = fieldStart ? { ...score, notes: score.notes.filter(note => note.beat >= fieldStart) } : score
      field = new Waterfall(canvas, visibleScore)
    }
    field.draw(beat)
    const lane = playing && remaining === 0 ? noteLane(beat) : -1
    if (lane !== lastLane) {
      keyElements[lastLane]?.classList.remove('hit')
      keyElements[lane]?.classList.add('hit')
      lastLane = lane
    }
    if (!scrubbing) {
      seek.value = String(progressBeat)
      time.textContent = formatTime(progressBeat * 60 / score.bpm)
    }
    seek.style.setProperty('--progress', (Number(seek.value) / transport.endBeat * 100) + '%')
    if (playing && !disposed) animation = view.requestAnimationFrame(draw)
    else animation = 0
  }

  function refresh() {
    view.cancelAnimationFrame(animation)
    draw()
  }

  async function startPlayback(entry?: number) {
    try {
      if (entry === undefined) await transport.play()
      else await transport.startAt(entry)
    } catch {
      if (!disposed) { notice('声音设备暂时不可用，请再点一次播放。'); refresh() }
      return
    }
    if (disposed) return
    void keepAwake()
    refresh()
  }

  function visibilityChanged() {
    if (!pip && document.hidden) { transport.pause(); refresh() }
    else if (transport.playing) void keepAwake()
  }

  async function floatPlayer() {
    if (!pipAPI) return
    if (pip) { pip.close(); return }
    let popup: Window
    try {
      popup = await pipAPI.requestWindow({ width: 500, height: 390 })
    } catch {
      notice('未能打开浮窗。请用支持画中画的桌面浏览器重试。')
      return
    }
    if (disposed) { popup.close(); return }
    try {
      popup.document.documentElement.lang = 'zh-CN'
      popup.document.title = score.title + ' · 口琴谱台'
      const base = popup.document.createElement('base')
      base.href = document.baseURI
      popup.document.head.append(base)
      popup.document.body.className = 'pip-body'
      copyPlayerStyles(popup.document)
      popup.document.body.append(player)
      if (popup.getComputedStyle(player).display !== 'flex' ||
          popup.getComputedStyle(find('.back-link')).display !== 'none') {
        throw new Error('PiP player styles were not applied')
      }
    } catch {
      host.replaceChildren(player)
      popup.close()
      notice('浮窗样式未能载入，已返回播放页。')
      refresh()
      return
    }
    pip = popup
    view.cancelAnimationFrame(animation)
    view = popup
    popup.addEventListener('pagehide', () => {
      popup.removeEventListener('resize', refresh)
      popup.cancelAnimationFrame(animation)
      pip = null
      view = window
      if (disposed) return
      host.replaceChildren(player)
      transport.setSchedulerWindow(window)
      if (document.hidden) transport.pause()
      if (transport.playing) void keepAwake()
      refresh()
    }, {once:true})
    host.innerHTML = `<div class="floating-home">${icon('pip')}<h1>曲谱正在浮窗中显示</h1><button class="hero-action">收回浮窗</button></div>`
    host.querySelector('button')!.onclick = () => popup.close()
    transport.setSchedulerWindow(popup)
    releaseWakeLock()
    popup.addEventListener('resize', refresh)
    refresh()
  }

  playButton.onclick = () => {
    if (transport.playing) { transport.pause(); refresh() }
    else void startPlayback()
  }
  if (highlight) find<HTMLButtonElement>('#highlight').onclick = () => void startPlayback(highlight.beat)
  find<HTMLButtonElement>('#restart').onclick = () => { transport.pause(); transport.seek(0); refresh() }
  sound.onclick = () => { transport.setMuted(!transport.muted); savePreference('muted', String(transport.muted)); updateSound() }
  rate.onchange = () => { transport.setRate(Number(rate.value)); savePreference('rate', rate.value); refresh() }
  seek.oninput = () => {
    scrubbing = true
    time.textContent = formatTime(Number(seek.value) * 60 / score.bpm)
    seek.style.setProperty('--progress', (Number(seek.value) / transport.endBeat * 100) + '%')
  }
  seek.onchange = () => { scrubbing = false; transport.seek(Number(seek.value)); refresh() }
  seek.onblur = () => { if (scrubbing) { scrubbing = false; refresh() } }
  const float = player.querySelector<HTMLButtonElement>('#float')
  if (float) float.onclick = () => void floatPlayer()
  find<HTMLButtonElement>('#full').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.fullscreenEnabled) await player.requestFullscreen()
      else notice('在 iPhone 上可从 Safari「分享 → 添加到主屏幕」开启独立全屏播放。')
    } catch { notice('当前浏览器未能进入全屏。可将网页添加到主屏幕。') }
  }
  window.addEventListener('resize', refresh)
  document.addEventListener('visibilitychange', visibilityChanged)
  updateSound()
  refresh()

  return () => {
    disposed = true
    view.cancelAnimationFrame(animation)
    window.clearTimeout(noticeTimer)
    window.removeEventListener('resize', refresh)
    document.removeEventListener('visibilitychange', visibilityChanged)
    pip?.close()
    releaseWakeLock()
    transport.dispose()
    field.dispose()
  }
}

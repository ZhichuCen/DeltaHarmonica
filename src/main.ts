import './style.css'
import { icon } from './icons'
import { escapeHTML as esc, formatTime } from './shared'
import { mountPlayer } from './player'
import type { ScoreFile, SongSummary } from './types'
import { openScore } from './online-score'

const app = document.querySelector<HTMLElement>('#app')!
let songs: SongSummary[] = []
let currentView = 0
let releasePlayer: (() => void) | undefined
let term = ''
let level = '全部'
const libraryURL = new URL(import.meta.env.BASE_URL + 'library/', document.baseURI)
const logo = '<span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
const wordmark = `<a class="brand" href="#" aria-label="口琴谱台首页">${logo}<span><strong>口琴谱台</strong><small>DELTA HARMONICA</small></span></a>`

function showHelp() {
  const dlg = document.createElement('dialog')
  dlg.className = 'help'
  dlg.innerHTML = `<div class="help-heading"><h2>演奏指南</h2><button class="ico" aria-label="关闭">${icon('x')}</button></div>
  <h3>手机看谱，电脑手弹</h3><p>选曲后点播放。预备拍结束，音块底端碰到亮线时按键，沿音块长度保持。音块上的「左」「右」「中」提示需同时按住的鼠标键。</p>
  <div class="help-keys">${['Z','X','C','V','B','N','M',','].map(k=>'<kbd>'+k+'</kbd>').join('')}</div>
  <h3>iPhone 全屏</h3><p>在 Safari 的分享菜单中选择「添加到主屏幕」，开启「作为网页 App 打开」，再从主屏幕启动。</p>
  <h3>电脑浮窗</h3><p>在支持的桌面浏览器中点播放器的「浮窗」。建议搭配游戏的无边框窗口模式。点击游戏窗口后，继续看谱手弹。</p>`
  document.body.append(dlg)
  dlg.querySelector('button')!.onclick = () => dlg.close()
  dlg.onclick = e => { if (e.target === dlg) dlg.close() }
  dlg.onclose = () => dlg.remove()
  dlg.showModal()
}

function renderLibrary() {
  document.title = '曲谱库 · 口琴谱台'
  const featured = songs.find(song => song.id === 'twinkle') || songs[0]
  app.innerHTML = `<header class="site-header"><div class="header-inner">${wordmark}
    <button class="help-link" id="open-help">${icon('help')}使用说明</button></div></header>
    <main class="library"><section class="hero"><div class="hero-text">
    <div class="hero-label"><i></i>三角洲行动 · 口琴练习</div><h1>曲谱库</h1>
    <p>手机看谱，电脑跟弹。</p>
    ${featured ? `<a class="hero-action" href="#play/${featured.id}">${icon('play')}练习《${esc(featured.title)}》</a>` : ''}
    </div></section>
    <section class="collection" aria-label="曲目列表"><div class="collection-head">
      <h2>全部曲谱 <span>${songs.length} 首</span></h2>
      <label class="search">${icon('search')}<input type="search" aria-label="搜索曲名或作者" placeholder="搜索曲名或作者" value="${esc(term)}"></label>
    </div><div class="filters" aria-label="按难度筛选">${['全部',...new Set(songs.map(s=>s.level))].map(l=>`<button data-level="${esc(l)}" aria-pressed="${l===level}">${esc(l)}</button>`).join('')}</div>
    <div class="track-head" aria-hidden="true"><span>曲名 / 作者</span><span>难度</span><span>速度</span><span>时长</span><span></span></div>
    <div id="tracks"></div></section></main>`
  app.querySelector<HTMLButtonElement>('#open-help')!.onclick = showHelp
  app.querySelector('input')!.oninput = e => { term = (e.target as HTMLInputElement).value; renderTracks() }
  app.querySelectorAll<HTMLButtonElement>('[data-level]').forEach(button => {
    button.onclick = () => {
      level = button.dataset.level!
      app.querySelectorAll<HTMLButtonElement>('[data-level]').forEach(item => item.setAttribute('aria-pressed', String(item === button)))
      renderTracks()
    }
  })
  renderTracks()
}

function renderTracks() {
  const target = app.querySelector('#tracks')!
  const match = term.trim().toLocaleLowerCase()
  const filtered = songs.filter(s => (level === '全部' || s.level === level) && [s.title,s.artist,...(s.aliases ?? [])].join(' ').toLocaleLowerCase().includes(match))
  target.innerHTML = filtered.map(song => {
    const cover = songs.indexOf(song) % 6
    const difficulty = song.level === '挑战' ? 3 : song.level === '进阶' ? 2 : 1
    return `<a class="track" href="#play/${song.id}" aria-label="打开${esc(song.title)}">
      <span class="track-name"><span class="cover cover-${cover}" aria-hidden="true"><i></i></span>
      <span class="track-title"><strong>${esc(song.title)}</strong><small>${esc([song.artist,song.edition].filter(Boolean).join(' · '))}</small></span></span>
      <span class="difficulty d${difficulty}"><i><b></b><b></b><b></b></i>${esc(song.level)}</span>
      <span class="track-bpm">${song.bpm} <small>BPM</small></span><span class="track-time">${formatTime(song.totalBeats * 60 / song.bpm)}</span>
      <span class="row-play">${icon('play')}</span></a>`
  }).join('') || '<p class="empty">没有找到匹配的曲谱。</p>'
}

async function getJSON<T>(path: string): Promise<T> {
  const response = await fetch(new URL(path, libraryURL))
  if (!response.ok) throw Error(String(response.status))
  return response.json()
}

async function route() {
  const revision = ++currentView
  releasePlayer?.()
  releasePlayer = undefined
  try {
    if (!songs.length) songs = (await getJSON<{songs:SongSummary[]}>('index.json')).songs
    if (revision !== currentView) return
    const id = /^#play\/([a-z0-9-]+)$/.exec(location.hash)?.[1]
    if (!id || !songs.some(song => song.id === id)) { renderLibrary(); return }
    app.innerHTML = '<p class="loading" role="status">正在打开曲谱…</p>'
    const file = await getJSON<ScoreFile>(id + '.json')
    if (revision !== currentView) return
    if (file.source) app.innerHTML = '<div class="loading"><p role="status">正在读取社区曲谱…</p><a href="#">返回曲库</a></div>'
    const score = await openScore(file)
    if (revision !== currentView) return
    document.title = score.title + ' · 口琴谱台'
    releasePlayer = mountPlayer(app, score)
  } catch (error) {
    if (revision !== currentView) return
    const message = error instanceof Error && error.name === 'ChartError' ? error.message : '曲谱加载失败，请检查网络后再试。'
    app.innerHTML = `<div class="loading" role="alert"><p>${esc(message)}</p><button id="retry">重新加载</button> <a href="#">返回曲库</a></div>`
    app.querySelector<HTMLButtonElement>('#retry')!.onclick = () => void route()
  }
  window.scrollTo(0, 0)
}

window.addEventListener('hashchange', () => { window.scrollTo(0, 0); void route() })
void route()
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => { /* Online playback remains available. */ })
  })
}

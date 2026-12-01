import type { ChartSource, Score, ScoreFile } from './types'
import { parseNumberScore } from './number-score'

function chartError(message: string) {
  const error = new Error(message)
  error.name = 'ChartError'
  return error
}

function downloadURLs(file: string) {
  const url = new URL(file)
  const raw = /^\/([^/]+)\/([^/]+)\/([a-f0-9]{40})\/(.+)$/.exec(url.pathname)
  if (url.hostname === 'raw.githubusercontent.com' && raw) {
    const [, user, repo, revision, path] = raw
    return [file, `https://cdn.jsdelivr.net/gh/${user}/${repo}@${revision}/${path}`]
  }
  return [file]
}

async function download(source: ChartSource) {
  const key = new URL('library/personal-cache/' + source.sha256, document.baseURI).href
  let cache: Cache | undefined
  try {
    cache = await caches.open('dh-personal-scores:' + new URL('.', document.baseURI).pathname)
    const saved = await cache.match(key)
    if (saved) return new Uint8Array(await saved.arrayBuffer())
  } catch { /* Private browsing can disable persistent caches. */ }

  let changed = false
  for (const url of downloadURLs(source.file)) {
    const abort = new AbortController()
    const timeout = window.setTimeout(() => abort.abort(), 8000)
    try {
      const response = await fetch(url, { signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!response.ok) continue
      const buffer = await response.arrayBuffer()
      if (globalThis.crypto?.subtle) {
        const digest = await crypto.subtle.digest('SHA-256', buffer)
        const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
        if (hex !== source.sha256) { changed = true; continue }
      }
      return { buffer, cache, key }
    } catch { /* Retry the alternate distribution URL if available. */ }
    finally { clearTimeout(timeout) }
  }
  throw chartError(changed ? '谱源文件已更新，当前版本暂时无法核验。' : '这首社区谱首次播放需要联网。请检查网络后重试。')
}

export async function openScore(file: ScoreFile): Promise<Score> {
  if ('notes' in file) return file
  const source = file.source
  const data = await download(source)
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer)
  let parsed: Pick<Score, 'notes' | 'totalBeats'>
  if (source.format === 'midi') {
    const { parseMidiScore } = await import('./midi-score')
    parsed = parseMidiScore(bytes, { track: source.track!, bpm: file.bpm, transpose: source.transpose })
  } else if (source.format === 'lyre-json') {
    const { parseLyreScore } = await import('./lyre-score')
    parsed = parseLyreScore(new TextDecoder().decode(bytes), { bpm: file.bpm, transpose: source.transpose })
  } else {
    parsed = parseNumberScore(new TextDecoder().decode(bytes))
  }
  if (parsed.notes.length !== file.noteCount || Math.abs(parsed.totalBeats - file.totalBeats) > 0.02) {
    throw chartError('这份谱面的内容与曲库记录不一致，请刷新曲库后重试。')
  }
  if (!(data instanceof Uint8Array) && data.cache) {
    try { await data.cache.put(data.key, new Response(data.buffer)) } catch { /* Playback can proceed without offline storage. */ }
  }
  return { ...file, notes: parsed.notes }
}

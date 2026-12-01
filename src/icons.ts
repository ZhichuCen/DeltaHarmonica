const paths = {
  library: '<path d="M4 4h4v16H4zM11 4h3v16h-3zM16 5l3-1 4 15-3 1z"/>',
  music: '<path d="M9 18V6l11-2v12M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  play: '<path d="m8 4 12 8-12 8z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor" stroke="none"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  back: '<path d="m14 5-7 7 7 7"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.4a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.1-2.5 4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  tempo: '<path d="m8 3-5 17h16L14 3zM10 16l8-10M6 16h9"/>',
  level: '<path d="M5 19v-3m6 3v-8m6 8V5" stroke-width="3"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  sound: '<path d="m12 4-6 5H3v6h3l6 5zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="m12 4-6 5H3v6h3l6 5zM16 9l5 6m0-6-5 6"/>',
  pip: '<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="11" y="11" width="8" height="6" rx="1" fill="currentColor" stroke="none"/>',
  fullscreen: '<path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5"/>',
  restart: '<path d="M3 10a9 9 0 1 1 1 8M3 4v6h6"/>',
  arrow: '<path d="M4 12h15m-7-7 7 7-7 7"/>',
  sliders: '<path d="M4 7h8m5 0h3M4 17h3m5 0h8"/><circle cx="14.5" cy="7" r="2.5"/><circle cx="9.5" cy="17" r="2.5"/>',
} as const
export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}

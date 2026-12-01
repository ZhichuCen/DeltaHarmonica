export function escapeHTML(value: string) {
  return value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!))
}

export function formatTime(seconds: number) {
  const whole = Math.max(0, Math.round(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export function readPreference(key: string) {
  try { return localStorage.getItem('dh.' + key) } catch { return null }
}

export function savePreference(key: string, value: string) {
  try { localStorage.setItem('dh.' + key, value) } catch { /* Storage may be disabled. */ }
}

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// Run after npm run build. An optional directory argument tests a previous build.
const dist = resolve(process.argv[2] ?? 'dist');
assert(existsSync(join(dist, 'index.html')), 'Build the production site with npm run build first');
const base = '/DeltaHarmonica/';
const server = await preview({
  configFile: false,
  base,
  build: { outDir: dist },
  preview: { host: '127.0.0.1', port: 0 },
  logLevel: 'silent',
});

let browser;
let popup;
let refusedStyles = 0;
async function screenshot(path) {
  await mkdir(dirname(path), { recursive: true });
  await popup.screenshot({ path, timeout: 5000 });
  console.log(`PiP screenshot: ${path}`);
}

async function verifyLayout(popup) {
  const layout = await popup.evaluate(() => {
    function bounds(element) {
      const { left, top, width, height, right, bottom } = element.getBoundingClientRect();
      return { left, top, width, height, right, bottom };
    }
    const keys = [...document.querySelectorAll('.rail-keys strong')];
    const controls = [...document.querySelectorAll('#seek, #sound, #restart, #play, .rate select')];
    return {
      width: innerWidth, height: innerHeight,
      background: getComputedStyle(document.querySelector('.player')).backgroundColor,
      backIcon: document.querySelector('.back-link svg')?.getClientRects().length ?? 0,
      canvas: bounds(document.querySelector('canvas')),
      labels: keys.map(key => key.textContent),
      keys: keys.map(key => bounds(key)),
      controls: controls.map(control => bounds(control)),
    };
  });
  const rgb = layout.background.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  assert(rgb && rgb.slice(1).every(value => Number(value) < 80), `PiP player background is ${layout.background}`);
  assert.equal(layout.backIcon, 0, 'The library back arrow should be hidden in PiP');
  assert(layout.canvas.width * layout.canvas.height > layout.width * layout.height / 2,
    `Canvas ${layout.canvas.width}x${layout.canvas.height} does not fill most of the ${layout.width}x${layout.height} window`);
  assert.deepEqual(layout.labels, ['Z', 'X', 'C', 'V', 'B', 'N', 'M', ',']);
  assert.equal(layout.controls.length, 5, 'Expected seek, sound, restart, play and speed controls');
  for (const rect of [layout.canvas, ...layout.keys, ...layout.controls]) {
    assert(rect.width > 0 && rect.height > 0 && rect.left >= -1 && rect.top >= -1 &&
      rect.right <= layout.width + 1 && rect.bottom <= layout.height + 1, `Outside PiP viewport: ${JSON.stringify(rect)}`);
  }
  for (const [i, key] of layout.keys.entries()) {
    assert(Math.abs(key.top - layout.keys[0].top) < 2 && (!i || key.left >= layout.keys[i - 1].right),
      'The eight key labels should be visible in one ordered row');
  }
  return layout;
}

try {
  // Use the full browser. The separate headless shell does not provide Document PiP.
  const channel = existsSync(chromium.executablePath()) ? 'chromium' : 'chrome';
  browser = await chromium.launch({ channel, args: ['--window-size=1440,1000'] });
  const context = await browser.newContext({ viewport: null, serviceWorkers: 'block' });
  context.setDefaultTimeout(10000);
  let blockStyles = false;
  await context.route('**/*.css', async route => {
    if (blockStyles) {
      refusedStyles++;
      await route.abort('internetdisconnected');
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'no-store' } });
  });

  const opener = await context.newPage();
  await opener.goto(`http://127.0.0.1:${server.httpServer.address().port}${base}`);
  await opener.getByRole('link', { name: '打开小星星', exact: true }).click();
  const float = opener.getByRole('button', { name: '浮窗', exact: true });
  await float.waitFor();
  await opener.waitForFunction(() => getComputedStyle(document.querySelector('.rail-keys')).display === 'grid');
  blockStyles = true;
  const newWindow = context.waitForEvent('page');
  await float.click();
  popup = await newWindow;
  await popup.locator('.player').waitFor({ state: 'attached' });
  assert(await opener.evaluate(() => Boolean(window.documentPictureInPicture?.window)), 'Expected a real Document PiP window');
  await popup.waitForFunction(() => getComputedStyle(document.querySelector('.rail-keys')).display === 'grid', null, { timeout: 3000 })
    .catch(error => { if (error.name !== 'TimeoutError') throw error; });

  const native = await verifyLayout(popup);
  const size = { width: 500, height: 390 };
  await popup.evaluate(({ width, height }) => {
    // Document PiP resizes the outer window, whose title bar varies by OS.
    window.resizeTo(width + outerWidth - innerWidth, height + outerHeight - innerHeight);
  }, size);
  const atTarget = ({ width, height }) => innerWidth === width && innerHeight === height;
  try {
    await popup.waitForFunction(atTarget, size, { timeout: 1500 });
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    // Some window managers constrain native PiP bounds. Set the child viewport
    // through CDP after verifying its real, unconstrained layout above.
    await popup.setViewportSize(size);
    await popup.waitForFunction(atTarget, size);
  }
  const compact = await verifyLayout(popup);

  await popup.getByRole('button', { name: '开始播放', exact: true }).click();
  await popup.waitForFunction(() => document.querySelector('#state').textContent === '播放中' &&
    Number(document.querySelector('#seek').value) > 0.25);
  // Look inside the canvas above its judgment line: a sized but blank canvas fails.
  const brightSamples = await popup.locator('canvas').evaluate(canvas => {
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    let lit = 0;
    for (let y = 4; y < height * 0.9; y += 8) {
      for (let x = 4; x < width; x += 8) {
        const offset = 4 * (y * width + x);
        if (data[offset] + data[offset + 1] + data[offset + 2] > 480 && data[offset + 3] > 200) lit++;
      }
    }
    return lit;
  });
  assert(brightSamples > 5, 'No visible note blocks painted on the playing PiP canvas');
  if (process.env.PIP_SCREENSHOT) await screenshot(resolve(process.env.PIP_SCREENSHOT));
  await popup.getByRole('button', { name: '暂停', exact: true }).click();
  const closed = popup.waitForEvent('close');
  await opener.getByRole('button', { name: '收回浮窗', exact: true }).click();
  await closed;
  await opener.getByRole('button', { name: '继续播放', exact: true }).waitFor();
  assert(Number(await opener.locator('#seek').inputValue()) > 0.25, 'Returning the player should retain its progress');
  assert(await opener.getByRole('link', { name: '返回曲谱库' }).isVisible(), 'Main-window navigation should be restored');
  console.log(`Document PiP passed at native ${native.width}x${native.height} and compact ${compact.width}x${compact.height}, ${refusedStyles} independent CSS requests blocked.`);
} catch (error) {
  if (popup && !popup.isClosed()) {
    const path = process.env.PIP_SCREENSHOT ?? join(tmpdir(), `delta-pip-failure-${Date.now()}.png`);
    await screenshot(resolve(path)).catch(cause => console.error('PiP screenshot unavailable:', cause.message));
  }
  throw error;
} finally {
  await browser?.close();
  await server.close();
}

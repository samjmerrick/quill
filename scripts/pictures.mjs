// Makes the pictures in docs/images/: the banner and social preview from docs/images/banner.html, and the screenshots from
// a Quill of its own with sample data in it. The last is website/page.png: the same note without its cover.
//   npm run build && npm run pictures
// Needs a Chromium (CHROME_BIN, or the one Playwright has downloaded), and the fonts Roboto and Noto Color Emoji to come out the same.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { chrome } from './chrome.mjs';

const root = join(import.meta.dirname, '..'), images = join(root, 'docs/images');
const data = mkdtempSync(join(tmpdir(), 'quill-pictures-'));
const port = await new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const url = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), PUBLIC_URL: url, DATA_DIR: data, PB_BIN: execFileSync(join(root, 'scripts/pocketbase.sh'), { encoding: 'utf8' }).trim() };
execFileSync('node', [join(root, 'dist-server/sample-data.js')], { env, stdio: 'inherit' });
const server = spawn('node', [join(root, 'dist-server/main.js')], { env: { ...env, DEMO: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
const ended = new Promise((ok) => server.once('exit', ok));
const browser = await chromium.launch({ executablePath: chrome() });

async function drawn(name, width, height, scale, hash = '') {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(pathToFileURL(join(images, 'banner.html')) + hash);
  await page.screenshot({ path: join(images, name), omitBackground: true });
  await page.close();
}

const DEVICES = {
  computer: { viewport: { width: 1200, height: 880 }, deviceScaleFactor: 1.5 },
  phone: { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
async function shots(device, colorScheme, pages) {
  const context = await browser.newContext({ ...DEVICES[device], colorScheme, locale: 'en-GB' });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByText('Kitchen ideas').or(page.getByRole('button', { name: 'Menu' })).first().waitFor();
  for (const [name, title, ready] of pages) {
    if (device === 'phone') await page.getByRole('button', { name: 'Menu' }).click();
    if (name === 'page') for (const inside of ['Allotment', 'A week in the hills']) await page.locator('.side-it.note', { hasText: inside }).locator('.twisty').click();
    await page.locator('.side-link', { hasText: title }).click();
    if (name === 'board') await page.getByText('Shelf', { exact: true }).last().click();
    await page.locator(ready).first().waitFor();
    if (device === 'computer') await page.setViewportSize({ width: 1200, height: name === 'page' ? 880 : 640 });
    await page.mouse.move(600, 5);
    if (name === 'whiteboard') await page.getByRole('button', { name: 'Fit' }).click();
    await page.waitForTimeout(900); // covers and cards fade in
    await page.screenshot({ path: join(images, `${name}-${colorScheme}.png`) });
  }
  await context.close();
}

async function forWebsite() {
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1.5, colorScheme: 'light', locale: 'en-GB' });
  const page = await context.newPage();
  await page.goto(url);
  await page.locator('.side-link', { hasText: 'Allotment' }).last().click();
  await page.locator('.db').first().waitFor();
  await page.mouse.move(700, 100);
  await page.getByText('Change', { exact: true }).click();
  await page.getByText('Remove', { exact: true }).click();
  await page.mouse.move(600, 5);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(root, 'website/page.png') });
  await context.close();
}

try {
  await drawn('banner.png', 732, 206, 2560 / 732);
  await drawn('social.png', 640, 320, 2, '#social');
  for (const end = Date.now() + 30_000; !(await fetch(`${url}/healthz`).catch(() => null))?.ok;) {
    if (Date.now() > end) throw new Error('Quill didn’t start');
    await new Promise((r) => setTimeout(r, 100));
  }
  for (const look of ['light', 'dark']) {
    await shots('computer', look, [['page', 'Allotment', '.db'], ['board', 'Books', '.db'], ['whiteboard', 'Kitchen ideas', '.wb']]);
    await shots('phone', look, [['phone', 'Allotment', '.db']]);
  }
  await forWebsite();
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await ended;
  rmSync(data, { recursive: true, force: true });
}

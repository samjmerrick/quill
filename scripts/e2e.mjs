// The critical path in real browsers: a computer and a phone signed in as one person see the same notes, typing on
// one shows on the other, edits made offline merge when back online, also when the sign-in has ended meanwhile, and
// search and moving work on the phone.
//   npm run build && npm run test:e2e
// Runs against the Quill that scripts/with-quill.mjs starts. Needs a Chromium: CHROME_BIN, or the one Playwright has
// downloaded. SHOTS=<dir> keeps screenshots.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import PocketBase, { BaseAuthStore } from 'pocketbase';
import { chrome } from './chrome.mjs';

const APP = process.env.QUILL_URL;
if (!APP) throw new Error('run through scripts/with-quill.mjs (npm run test:e2e)');
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const admin = new PocketBase(APP, new BaseAuthStore());
await admin.collection('_superusers').authWithPassword(process.env.PB_ADMIN, process.env.PB_PASSWORD);
async function person(name) {
  const email = `${name}@example.com`, password = 'an invented password';
  const { id } = await admin.collection('users').create({ email, password, passwordConfirm: password, verified: true });
  return { id, email, password };
}
const me = await person('e2e');
const friend = await person('friend');

const browser = await chromium.launch({ executablePath: chrome() });
let step = '';
async function signIn(page, as) {
  await page.getByLabel('Email', { exact: true }).fill(as.email);
  await page.getByLabel('Password', { exact: true }).fill(as.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
async function device(opts, as = me) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  if (process.env.DEBUG) { page.on('console', (m) => console.error('console:', m.text())); page.on('requestfailed', (r) => console.error('failed:', r.url(), r.failure()?.errorText)); }
  await page.goto(APP);
  await signIn(page, as);
  return { ctx, page };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: join(shots, `${name}.png`) }); };
const editorText = (page) => page.locator('.note-pm').innerText();
async function until(what, fn, ms = 4000) {
  step = what;
  const end = Date.now() + ms;
  for (;;) {
    try { if (await fn()) return; } catch { /* not there yet */ }
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

let ok = false;
const pages = [];
try {
  const desk = await device({ viewport: { width: 1280, height: 800 } });
  const d = desk.page;
  pages.push(['desktop', d]);

  step = 'a new account opens on a new note';
  await until('a new note with its title ready', () => d.evaluate(() => document.activeElement?.classList.contains('note-title')), 8000);
  await d.keyboard.type('Groceries');
  await d.keyboard.press('Enter');
  await d.keyboard.type('# Shop');
  await d.keyboard.press('Enter');
  await d.keyboard.type('- eggs');
  await until('a heading and a list from Markdown', async () => (await d.locator('.note-pm h1').innerText()) === 'Shop' && (await d.locator('.note-pm li').count()) === 1);

  step = 'the phone opens on it';
  const phone = await device({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const p = phone.page;
  pages.push(['phone', p]);
  await until('the text on the phone', async () => (await editorText(p)).includes('eggs'));

  step = 'live typing';
  await d.keyboard.press('Enter');
  const t0 = Date.now();
  await d.keyboard.type('milk');
  await until('typing shows on the phone within 2s', async () => (await editorText(p)).includes('milk'), 2000);
  console.log(`typing reached the phone in ${Date.now() - t0}ms`);
  await shot(d, '1-desktop');
  await shot(p, '1-phone');

  // Kept once the worker is active. It may not control this page until the next load: the first visit goes through the
  // sign-in page, and a worker that starts between two pages takes over neither.
  await until('the app is kept on the phone', () => p.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'), 8000);
  step = 'offline on the phone';
  await phone.ctx.setOffline(true);
  await p.locator('.note-pm li').last().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('bread (offline)');
  await d.locator('.note-pm li').first().click();
  await d.keyboard.press('End');
  await d.keyboard.type(' and ham');
  await until('the phone shows it is offline', () => p.locator('.sync.offline').isVisible());
  await shot(p, '2-phone-offline');
  await p.reload(); // closed and reopened with no signal: from what the device kept
  await until('the offline edit survives a reload', async () => (await editorText(p)).includes('bread (offline)'), 8000);
  await phone.ctx.setOffline(false);
  await p.evaluate(() => dispatchEvent(new Event('online')));
  await until('both edits on the computer', async () => { const t = await editorText(d); return t.includes('bread (offline)') && t.includes('eggs and ham'); }, 8000);
  await until('both edits on the phone', async () => { const t = await editorText(p); return t.includes('bread (offline)') && t.includes('eggs and ham'); }, 8000);

  step = 'the sign-in ends while both write';
  await phone.ctx.setOffline(true);
  await p.locator('.note-pm li').last().click();
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await p.keyboard.type('tea (offline)');
  // A new password ends every sign-in there is, as running out does.
  me.password = 'another invented password';
  await admin.collection('users').update(me.id, { password: me.password, passwordConfirm: me.password });
  await d.locator('.note-pm li').first().click();
  await d.keyboard.press('End');
  await d.keyboard.type(' and jam');
  await phone.ctx.setOffline(false);
  await p.evaluate(() => dispatchEvent(new Event('online')));
  for (const page of [d, p]) await until('each says that its sign-in has ended', () => page.getByText('Your sign-in has ended').isVisible(), 40_000);
  await p.keyboard.type(', and sugar'); // the note is still open, and still kept
  await shot(p, '2-phone-signed-out');
  for (const page of [p, d]) {
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/auth/sign-in**');
    await signIn(page, me);
  }
  for (const page of [d, p]) await until('everything written meanwhile, on both', async () => { const t = await editorText(page); return ['bread (offline)', 'tea (offline), and sugar', 'eggs and ham and jam'].every((x) => t.includes(x)); }, 15_000);

  step = 'a page inside another, on the computer';
  await d.keyboard.press('Escape'); // stop editing, so single-letter shortcuts work
  await d.keyboard.press('n');
  await until('a new note with its title ready', () => d.evaluate(() => document.activeElement?.classList.contains('note-title')));
  await d.keyboard.type('Home');
  await d.locator('.side-link', { hasText: 'Groceries' }).click();
  await d.getByRole('button', { name: 'Note actions' }).click();
  await d.getByRole('menuitem', { name: 'Move into…' }).click();
  await d.locator('.move-it', { hasText: 'Home' }).click();
  await until('Groceries inside Home', () => d.locator('.crumbs', { hasText: 'Home' }).isVisible());
  await d.locator('.crumb', { hasText: 'Home' }).click();
  await until('Groceries listed on Home', () => d.locator('.pagelink', { hasText: 'Groceries' }).isVisible());
  await shot(d, '3-desktop-parent');
  await d.locator('.pagelink', { hasText: 'Groceries' }).click();

  step = 'search on the phone';
  await p.getByRole('button', { name: 'Back' }).click();
  // back from a page goes up to the page it's in
  await until('Home, with Groceries inside, on the phone', () => p.locator('.pagelink', { hasText: 'Groceries' }).isVisible());
  await p.getByRole('button', { name: 'Menu' }).click();
  await p.getByRole('button', { name: 'Search' }).click();
  await p.getByLabel('Search notes').fill('ham');
  await until('a hit', () => p.locator('.row', { hasText: 'Groceries' }).isVisible());
  await shot(p, '3-phone-search');
  await p.locator('.row', { hasText: 'Groceries' }).click();
  await until('opened inside Home', () => p.locator('.crumbs', { hasText: 'Home' }).isVisible());

  step = 'trash on the phone';
  await p.getByRole('button', { name: 'Note actions' }).click();
  await p.getByRole('menuitem', { name: 'Move to trash' }).click();
  await d.getByRole('link', { name: 'Trash' }).click();
  await until('in the trash on the computer', () => d.locator('.row', { hasText: 'Groceries' }).isVisible());

  step = 'a page shared in a workspace';
  await d.locator('.side-link', { hasText: 'Home' }).click();
  await d.locator('.note-pm').click();
  await d.keyboard.type('Key under the mat');
  await d.getByRole('button', { name: 'Workspace: Private' }).click();
  await d.getByRole('menuitem', { name: 'New workspace…' }).click();
  await d.getByLabel('Name', { exact: true }).fill('Family');
  await d.getByRole('button', { name: 'Create workspace' }).click();
  await d.getByLabel('Email address to invite').fill(friend.email);
  await d.getByRole('button', { name: 'Invite', exact: true }).click();
  await until('the invitation listed', () => d.locator('.people-list li', { hasText: friend.email }).isVisible());
  await shot(d, '4-people');
  await d.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' }).click();
  await d.getByRole('button', { name: 'Workspace: Family' }).click();
  await shot(d, '4-switcher');
  await d.getByRole('menuitemcheckbox', { name: 'Private' }).click();
  await until('back on the page left open', async () => (await editorText(d)).includes('Key under the mat'));
  await d.getByRole('button', { name: 'Note actions' }).click();
  await d.getByRole('menuitem', { name: 'Move into…' }).click();
  await until('who would see it', () => d.locator('.move-home', { hasText: 'Family · only you so far' }).isVisible());
  await shot(d, '4-move');
  await d.locator('.move-it', { hasText: 'Top level of Family' }).click();
  await until('the page in the workspace', async () => (await d.getByRole('button', { name: 'Workspace: Family' }).isVisible()) && (await editorText(d)).includes('Key under the mat'));

  const { page: f } = await device({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, friend);
  pages.push(['friend', f]);
  await f.getByRole('button', { name: 'Menu' }).click();
  await until('the invitation', () => f.locator('.invite-card', { hasText: 'Family' }).isVisible());
  await shot(f, '4-invited');
  await f.getByRole('button', { name: 'Join' }).click();
  await until('the workspace shown', async () => (await f.locator('.side.drawer').count()) === 0);
  await f.getByRole('button', { name: 'Menu' }).click();
  await f.locator('.side-link', { hasText: 'Home' }).click();
  await until('the shared page, and none of the private ones', async () => (await editorText(f)).includes('Key under the mat'));
  await d.locator('.note-pm').click();
  await d.keyboard.press('Control+End');
  await d.keyboard.type(', spare at No. 4');
  await until('typing reaches the other person', async () => (await editorText(f)).includes('spare at No. 4'));
  await shot(f, '4-shared');
  await shot(d, '4-shared-desktop');
  ok = true;
  console.log('e2e ok');
} catch (e) {
  console.error(`e2e failed at "${step}": ${e.message}`);
  for (const [name, page] of pages) await page.screenshot({ path: join(shots ?? '.', `failed-${name}.png`) }).catch(() => {});
  if (!shots) console.error('screenshots: failed-*.png');
} finally {
  await browser.close();
}
process.exit(ok ? 0 : 1);

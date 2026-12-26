// The Chromium for scripts/e2e.mjs and scripts/pictures.mjs: CHROME_BIN, or the newest one Playwright has downloaded.
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function chrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const root = join(homedir(), '.cache/ms-playwright');
  for (const d of readdirSync(root).filter((d) => d.startsWith('chromium')).sort().reverse()) {
    for (const p of ['chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-linux/headless_shell', 'chrome-headless-shell-linux64/chrome-headless-shell']) {
      if (existsSync(join(root, d, p))) return join(root, d, p);
    }
  }
  throw new Error('no Chromium: set CHROME_BIN');
}

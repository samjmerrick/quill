// quill restore <name>
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { restore } from './restore';

const data = process.env.DATA_DIR || '/data';
const name = process.argv[2];
try {
  if (!name) {
    const there = (await readdir(join(data, 'backups')).catch(() => [])).filter((f) => f.endsWith('.zip')).sort();
    throw new Error(`which one? ${there.length ? `There are:\n  ${there.join('\n  ')}` : 'There are none yet.'}`);
  }
  const aside = await restore(data, name.replace(/^.*\//, ''));
  console.log(`Restored ${name}. What was there before is in ${aside}: delete it once you’re happy.`);
} catch (e) {
  console.error(`Nothing was restored: ${(e as Error).message}`);
  process.exitCode = 1;
}

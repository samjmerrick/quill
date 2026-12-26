// Puts a copy made by the nightly backup back: `quill restore <name>`, with Quill stopped. What was there is moved
// aside, into backups/, and never deleted.
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createInflateRaw } from 'node:zlib';

interface Entry { name: string; method: number; crc: number; packed: number; size: number; at: number }

/** What's in a zip archive, from the list at its end. Large ones (zip64) too. */
async function entries(path: string): Promise<Entry[]> {
  const f = await open(path);
  try {
    const { size: length } = await f.stat();
    const read = async (at: number, n: number) => { const b = Buffer.alloc(n); const { bytesRead } = await f.read(b, 0, n, at); if (bytesRead !== n) throw new Error('the file is cut short'); return b; };
    const tail = await read(Math.max(0, length - 65_600), Math.min(length, 65_600));
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06'));
    if (end < 0) throw new Error('it isn’t a zip archive, or is cut short');
    let count = tail.readUInt16LE(end + 10), size = tail.readUInt32LE(end + 12), at = tail.readUInt32LE(end + 16);
    const big = end >= 20 && tail.readUInt32LE(end - 20) === 0x07064b50 ? Number(tail.readBigUInt64LE(end - 12)) : -1;
    if (big >= 0) { const b = await read(big, 56); count = Number(b.readBigUInt64LE(32)); size = Number(b.readBigUInt64LE(40)); at = Number(b.readBigUInt64LE(48)); }
    const list = await read(at, size);
    const out: Entry[] = [];
    for (let p = 0, i = 0; i < count; i++) {
      if (list.readUInt32LE(p) !== 0x02014b50) throw new Error('its list of files is damaged');
      const [nameSize, extraSize, noteSize] = [28, 30, 32].map((o) => list.readUInt16LE(p + o));
      const e = { name: list.toString('utf8', p + 46, p + 46 + nameSize), method: list.readUInt16LE(p + 10), crc: list.readUInt32LE(p + 16), packed: list.readUInt32LE(p + 20), size: list.readUInt32LE(p + 24), at: list.readUInt32LE(p + 42) };
      for (let x = p + 46 + nameSize, stop = x + extraSize; x + 4 <= stop; x += 4 + list.readUInt16LE(x + 2)) {
        if (list.readUInt16LE(x) !== 1) continue; // sizes too big for the fields above, in this order
        let v = x + 4;
        const next = () => { const n = Number(list.readBigUInt64LE(v)); v += 8; return n; };
        if (e.size === 0xffffffff) e.size = next();
        if (e.packed === 0xffffffff) e.packed = next();
        if (e.at === 0xffffffff) e.at = next();
      }
      const head = await read(e.at, 30);
      e.at += 30 + head.readUInt16LE(26) + head.readUInt16LE(28); // where its bytes start
      out.push(e);
      p += 46 + nameSize + extraSize + noteSize;
    }
    return out;
  } finally { await f.close(); }
}

/** Unpacks an archive into an empty folder, checking every file. */
export async function unpack(archive: string, into: string) {
  for (const e of await entries(archive)) {
    const to = resolve(into, e.name);
    if (!to.startsWith(resolve(into) + sep)) throw new Error(`it holds a file with a path outside it: ${e.name}`);
    if (e.name.endsWith('/')) { await mkdir(to, { recursive: true }); continue; }
    if (e.method !== 0 && e.method !== 8) throw new Error(`${e.name} is packed in a way this doesn’t know`);
    await mkdir(dirname(to), { recursive: true });
    let sum = 0, size = 0;
    const check = new Transform({ transform(chunk, _, done) { sum = crc32(chunk, sum); size += chunk.length; done(null, chunk); } });
    const out = createWriteStream(to, { flags: 'wx' });
    if (!e.packed) await pipeline([], out);
    else {
      const packed = createReadStream(archive, { start: e.at, end: e.at + e.packed - 1 });
      await (e.method === 8 ? pipeline(packed, createInflateRaw(), check, out) : pipeline(packed, check, out));
    }
    if (size !== e.size || sum !== e.crc) throw new Error(`${e.name} in it is damaged`);
  }
}

const KEEP = ['backups', '.lock'];

export async function restore(data: string, name: string): Promise<string> {
  if (!/^@?[\w.-]+\.zip$/.test(name)) throw new Error('name a file in backups/, such as @auto_pb_backup_quill_20270101030000.zip');
  const fresh = join(data, 'backups', '.restoring');
  await rm(fresh, { recursive: true, force: true });
  await mkdir(fresh);
  try {
    await unpack(join(data, 'backups', name), fresh);
    const got = await readdir(fresh);
    if (!got.includes('data.db')) throw new Error('it isn’t a copy of Quill’s data');
    // Only renames from here, so it's either all the old or, moments later, all the new.
    const aside = join(data, 'backups', `before-restore-${new Date().toISOString().replace(/\W/g, '').slice(0, 14)}`);
    await mkdir(aside);
    for (const f of await readdir(data)) if (!KEEP.includes(f)) await rename(join(data, f), join(aside, f));
    for (const f of got) if (!KEEP.includes(f)) await rename(join(fresh, f), join(data, f));
    return aside;
  } finally { await rm(fresh, { recursive: true, force: true }); }
}

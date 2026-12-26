// The server's own parts, without PocketBase: settings, whose address a request is from, and unpacking a backup.
import type { IncomingMessage } from 'node:http';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanName, consentPage, place } from '../server/agents';
import { forwarded } from '../server/proxy';
import { restore, unpack } from '../server/restore';
import { clientAddress, parseRedirects, readSettings, redirectAllowed } from '../server/settings';

const from = (headers: Record<string, string>, remoteAddress = '10.0.0.9') => ({ headers, socket: { remoteAddress } }) as unknown as IncomingMessage;

describe('settings', () => {
  it('start from sensible defaults, with empty counting as unset, and refuse what can’t be right', () => {
    expect(readSettings({ PUBLIC_URL: '', DEMO: '' })).toMatchObject({ publicUrl: 'http://localhost:8000', port: 8000, dataDir: '/data', demo: false, adminUi: false, proxies: 0, proxyHeader: 'x-forwarded-for' });
    expect(readSettings({ PUBLIC_URL: 'https://notes.example.com/', TRUSTED_PROXY: 'true' })).toMatchObject({ publicUrl: 'https://notes.example.com', proxies: 1 });
    for (const env of [{ PUBLIC_URL: 'https://example.com/quill' }, { PUBLIC_URL: 'notes.example.com' }, { DEMO: 'maybe' }, { PORT: '0' }, { TRUSTED_PROXY: '-1' }, { MCP_REDIRECT_URLS: 'http://example.com/cb' }, { MCP_REDIRECT_URLS: 'ftp://example.com/' }]) {
      expect(() => readSettings(env as NodeJS.ProcessEnv), JSON.stringify(env)).toThrow();
    }
  });

  it('let codes go only to the addresses listed', () => {
    const usual = parseRedirects();
    for (const ok of ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback', 'http://localhost:9/x', 'http://127.0.0.1:52000/callback']) expect(redirectAllowed(usual, ok), ok).toBe(true);
    for (const no of ['https://claude.ai/', 'https://claude.ai/api/mcp/auth_callback?x', 'https://claude.ai:444/api/mcp/auth_callback', 'https://localhost/x', 'http://localhost.example.com/', 'http://u@localhost/', 'http://localhost/#a', 'javascript:alert(1)', 7]) expect(redirectAllowed(usual, no), String(no)).toBe(false);
    expect(redirectAllowed(parseRedirects('https://agent.example.com/cb'), 'http://localhost:1/')).toBe(false);
  });
});

describe('a visitor’s address', () => {
  it('comes from a header only as far back as the proxies there are', () => {
    const header = { 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 3.3.3.3' };
    const at = (proxies: number, h: Record<string, string> = header, proxyHeader = 'x-forwarded-for') => clientAddress(from(h), { proxies, proxyHeader });
    expect([at(0), at(1), at(2), at(9)]).toEqual(['10.0.0.9', '3.3.3.3', '2.2.2.2', '10.0.0.9']);
    expect(at(1, { 'x-forwarded-for': 'nonsense' })).toBe('10.0.0.9');
    expect(at(1, { 'cf-connecting-ip': '2001:db8::1' }, 'cf-connecting-ip')).toBe('2001:db8::1');
    expect(clientAddress(from({}, '::ffff:10.0.0.8'), { proxies: 0, proxyHeader: 'x-forwarded-for' })).toBe('10.0.0.8');
  });

  it('is what PocketBase is told, whatever the visitor says', () => {
    const said = { 'x-real-ip': '6.6.6.6', 'x-forwarded-for': '6.6.6.6', 'x-forwarded-host': 'evil.example', forwarded: 'for=6.6.6.6', 'x-quill-internal': 'guess', connection: 'keep-alive, x-secret', 'x-secret': '1', cookie: 'a=b' };
    expect(forwarded(from(said), readSettings({ PUBLIC_URL: 'https://notes.example.com' }))).toEqual({ cookie: 'a=b', 'x-real-ip': '10.0.0.9', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'notes.example.com' });
  });
});

describe('the consent page', () => {
  it('can’t be written by the app’s name', () => {
    expect(cleanName('  a\u202eb\n\u0000c  ')).toBe('a b c');
    expect(cleanName('x'.repeat(200))).toHaveLength(60);
    expect(cleanName(undefined)).toBe('An app without a name');
    const page = consentPage({ name: 'x', redirectUri: 'https://a.example/<i>' }, { state: '"><script>' }, { id: '1', email: '<b>@example.com' });
    expect(page.body).not.toMatch(/<script>|<b>@/);
    expect(place('https://claude.ai/api')).toBe('claude.ai');
  });
});

// ---------- backups ----------

interface Part { name: string; data: string; stored?: boolean; crc?: number }
/** A zip archive, as small as they come. `big` writes the sizes and places the way archives over 4 GB do. */
function zip(parts: Part[], big = false) {
  const files: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const p of parts) {
    const name = Buffer.from(p.name), raw = Buffer.from(p.data), packed = p.stored ? raw : deflateRawSync(raw), crc = p.crc ?? crc32(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46), extra = Buffer.alloc(big ? 28 : 0);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(p.stored ? 0 : 8, 10); entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(big ? 0xffffffff : packed.length, 20); entry.writeUInt32LE(big ? 0xffffffff : raw.length, 24);
    entry.writeUInt16LE(name.length, 28); entry.writeUInt16LE(extra.length, 30); entry.writeUInt32LE(big ? 0xffffffff : at, 42);
    if (big) { extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2); extra.writeBigUInt64LE(BigInt(raw.length), 4); extra.writeBigUInt64LE(BigInt(packed.length), 12); extra.writeBigUInt64LE(BigInt(at), 20); }
    files.push(head, name, packed); list.push(entry, name, extra);
    at += 30 + name.length + packed.length;
  }
  const listed = Buffer.concat(list), tail: Buffer[] = [], end = Buffer.alloc(22);
  if (big) {
    const e = Buffer.alloc(56), l = Buffer.alloc(20);
    e.writeUInt32LE(0x06064b50, 0); e.writeBigUInt64LE(BigInt(parts.length), 32); e.writeBigUInt64LE(BigInt(listed.length), 40); e.writeBigUInt64LE(BigInt(at), 48);
    l.writeUInt32LE(0x07064b50, 0); l.writeBigUInt64LE(BigInt(at + listed.length), 8);
    tail.push(e, l);
  }
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(big ? 0xffff : parts.length, 10); end.writeUInt32LE(big ? 0xffffffff : listed.length, 12); end.writeUInt32LE(big ? 0xffffffff : at, 16);
  return Buffer.concat([...files, listed, ...tail, end]);
}

describe('restoring a backup', () => {
  let data: string;
  beforeEach(async () => { data = await mkdtemp(join(tmpdir(), 'quill-restore-')); await mkdir(join(data, 'backups')); await writeFile(join(data, 'data.db'), 'now'); await writeFile(join(data, '.lock'), ''); });
  afterEach(() => rm(data, { recursive: true, force: true }));
  const good = [{ name: 'data.db', data: 'then '.repeat(1000) }, { name: 'storage/abc/photo.png', data: 'png', stored: true }, { name: 'empty', data: '' }];
  const save = (name: string, bytes: Buffer) => writeFile(join(data, 'backups', name), bytes);

  it('puts everything back, files too, and keeps what was there', async () => {
    await mkdir(join(data, 'storage')); await writeFile(join(data, 'storage/later.png'), 'later');
    await save('a.zip', zip(good));
    const aside = await restore(data, 'a.zip');
    expect(await readFile(join(data, 'data.db'), 'utf8')).toBe(good[0].data);
    expect(await readFile(join(data, 'storage/abc/photo.png'), 'utf8')).toBe('png');
    expect(await readdir(join(data, 'storage'))).toEqual(['abc']);
    expect(await readFile(join(aside, 'data.db'), 'utf8')).toBe('now');
    expect(await readFile(join(aside, 'storage/later.png'), 'utf8')).toBe('later');
    expect((await readdir(join(data, 'backups'))).sort()).toEqual(['a.zip', aside.split('/').at(-1)]);
  });

  it('changes nothing when the copy is damaged, isn’t one, or reaches outside', async () => {
    const whole = zip(good);
    await save('cut.zip', whole.subarray(0, whole.length - 40));
    await save('sum.zip', zip([good[0], { ...good[1], crc: 1 }]));
    await save('other.zip', zip([{ name: 'notes.txt', data: 'x' }]));
    await save('out.zip', zip([...good, { name: '../../escaped', data: 'x' }]));
    await save('text.zip', Buffer.from('hello'));
    for (const name of ['cut.zip', 'sum.zip', 'other.zip', 'out.zip', 'text.zip', 'missing.zip', '../data.db', '']) await expect(restore(data, name), name).rejects.toThrow();
    expect((await readdir(data)).sort()).toEqual(['.lock', 'backups', 'data.db']);
    expect(await readFile(join(data, 'data.db'), 'utf8')).toBe('now');
    expect(await readdir(join(data, 'backups'))).not.toContain('.restoring');
  });

  it('reads the kind of archive a very large one is', async () => {
    await save('big.zip', zip(good, true));
    await mkdir(join(data, 'out'));
    await unpack(join(data, 'backups/big.zip'), join(data, 'out'));
    expect(await readFile(join(data, 'out/data.db'), 'utf8')).toBe(good[0].data);
  });
});

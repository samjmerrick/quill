// Images agents give the tools (src/agent/images.ts), with somewhere in memory to keep them. Keeping them in PocketBase
// is tested in sync.pb.test.ts.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { bringImages, fetcher, hasImages, isPublic, sniff, type Get, type Image, type ImageStore } from '../src/agent/images';
import { run, ToolError, type Notes } from '../src/agent/tools';
import { fileId } from '../src/lib/files';
import { coverOf, readTree } from '../src/lib/notes';
import { toMarkdown } from '../src/lib/readable';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
const never: Get = async (url) => { throw new ToolError(`${url} couldn’t be fetched.`); };

function setup(get: Get = async () => PNG) {
  const files = new Map<string, Image>();
  const store: ImageStore = { save: async (i) => { const id = fileId(); files.set(id, i); return id; }, has: async (id) => files.has(id), drop: async (id) => { files.delete(id); } };
  const docs = new Map<string, Y.Doc>();
  const n: Notes = { tree: new Y.Doc(), doc: (id) => { let d = docs.get(id); if (!d) { d = new Y.Doc(); docs.set(id, d); } return d; } };
  type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const call = (name: string, args: Record<string, unknown>) => bringImages(args, store, async (a) => run(n, name, a, (id) => id) as Any, get);
  return { files, n, call, note: (id: string) => readTree(n.tree).notes.get(id)! };
}

describe('images from agents', () => {
  it('makes any image an icon or a cover, and gives it back when read', async () => {
    const { files, n, call, note } = setup();
    const id = (await call('create_page', { title: 'Trip', icon: 'https://x.test/pics/logo.png?v=2', cover: 'https://x.test/sea' })).made.id;
    const [icon, cover] = [...files.keys()];
    expect(files.get(icon)).toMatchObject({ name: 'logo.png', type: 'image/png' });
    expect(files.get(cover)!.name).toBe('sea.png');
    expect(note(id).icon).toBe(`f:${icon}`);
    expect(coverOf(n.tree, id)).toEqual({ file: cover, y: 50 });
    expect(run(n, 'read_page', { page: id }, String)).toMatchObject({ icon: `quill-file:${icon}`, cover: `quill-file:${cover}` });

    // One already in Quill, for another page; and a database's.
    const db = (await call('create_database', { title: 'Books', icon: `quill-file:${icon}` })).made.id;
    expect(note(db).icon).toBe(`f:${icon}`);
    expect(files.size).toBe(2);
    await call('update_page', { page: id, icon: '🧳', cover: '' });
    expect(note(id).icon).toBe('🧳');
    expect(coverOf(n.tree, id)).toBeNull();
  });

  it('takes SVG source and data: URLs, and makes an SVG stand on its own', async () => {
    const { files, call, note } = setup(never);
    const id = (await call('create_page', { title: 'A', icon: '<svg viewBox="0 0 8 8"><circle r="4"/></svg>' })).made.id;
    const [svg] = [...files.values()];
    expect(svg.type).toBe('image/svg+xml');
    expect(new TextDecoder().decode(svg.data)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle r="4"/></svg>');
    await call('update_page', { page: id, icon: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}` });
    expect([...new Uint8Array(files.get(note(id).icon!.slice(2))!.data)]).toEqual([...PNG]);
  });

  it('puts images on lines of their own in the text, each kept once; the rest stay as written', async () => {
    const { files, n, call } = setup();
    const id = (await call('create_page', { title: 'A', markdown: 'Before\n![One](https://x.test/a_(1).png)\nafter\n\n![Two](https://x.test/a_(1).png "Title")\n\nInline ![x](https://x.test/b.png) here\n\n```\n![code](https://x.test/c.png)\n```' })).made.id;
    const [f] = [...files.keys()];
    expect(files.size).toBe(1);
    expect(toMarkdown(n.doc(id))).toContain(`Before\n\n![One](quill-file:${f})\n\nafter\n\n![Two](quill-file:${f})\n\nInline [x](https://x.test/b.png) here`);
    const db = (await call('create_database', { title: 'B', rows: [{ title: 'r', markdown: '![Row](https://x.test/r.png)' }] }));
    expect(toMarkdown(n.doc(db.rows[0].id))).toMatch(/^!\[Row\]\(quill-file:/);
  });

  it('leaves an image it can’t fetch as a link and says so, but refuses it as an icon', async () => {
    const { n, call, note } = setup(never);
    const out = await call('create_page', { title: 'A', markdown: 'Hi\n\n![Gone](https://x.test/gone.png)' });
    expect(out.notes).toEqual([expect.stringContaining('gone.png')]);
    expect(toMarkdown(n.doc(out.made.id))).toBe('Hi\n\n[Gone](https://x.test/gone.png)');
    await expect(call('update_page', { page: 'A', icon: 'https://x.test/gone.png' })).rejects.toThrow(ToolError);
    await expect(call('update_page', { page: 'A', icon: `quill-file:${fileId()}` })).rejects.toThrow(/no file/);
    expect(note(out.made.id).icon).toBeUndefined();
    expect(() => run(n, 'update_page', { page: 'A', icon: 'https://x.test/a.png' }, String)).toThrow(/isn’t an icon/);
  });

  it('keeps nothing of a call that fails, or of what isn’t an image', async () => {
    const a = setup();
    await expect(a.call('update_page', { page: 'Nowhere', icon: 'https://x.test/a.png' })).rejects.toThrow(/No page/);
    expect(a.files.size).toBe(0);
    const b = setup(async () => new TextEncoder().encode('<!doctype html><html><body><svg></svg></body></html>'));
    await expect(b.call('create_page', { title: 'A', icon: 'https://x.test/page' })).rejects.toThrow(/isn’t an image/);
    expect(b.files.size).toBe(0);
  });

  it('knows which calls have images, and images by their bytes', () => {
    expect(hasImages({ icon: '🧳', markdown: 'Text https://x.test/a.png' })).toBe(false);
    expect(hasImages({ markdown: '![a](quill-file:abc)' })).toBe(false);
    expect(hasImages({ rows: [{ title: 'x', markdown: '![a](https://x.test/a.png)' }] })).toBe(true);
    expect(sniff(new TextEncoder().encode('<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="x"/>'))).toBe('image/svg+xml');
    expect(sniff(new TextEncoder().encode('RIFF1234WEBPVP8 '))).toBe('image/webp');
    expect(sniff(new Uint8Array())).toBeNull();
  });
});

describe('fetching images', () => {
  let web: Server;
  let base = '';
  beforeAll(async () => {
    web = createServer((req, res) => {
      if (req.url === '/a.png') res.end(PNG);
      else if (req.url === '/moved') res.writeHead(302, { Location: '/a.png' }).end();
      else if (req.url === '/loop') res.writeHead(302, { Location: '/loop' }).end();
      else if (req.url === '/inside') res.writeHead(302, { Location: base.replace('127.0.0.1', '127.0.0.2') }).end();
      else if (req.url === '/big') { const c = Buffer.alloc(1 << 20); const more = () => { while (!res.destroyed && res.write(c)); }; res.on('drain', more); more(); }
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  });
  afterAll(() => { web.closeAllConnections(); web.close(); });
  const signal = () => AbortSignal.timeout(5000);

  it('follows redirects, and stops at an error, a loop or something too big', async () => {
    const get = fetcher((ip) => ip === '127.0.0.1');
    expect([...await get(`${base}/moved`, signal())]).toEqual([...PNG]);
    expect([...await get(`${base.replace('127.0.0.1', 'localhost')}/a.png`, signal())]).toEqual([...PNG]);
    await expect(get(`${base}/none`, signal())).rejects.toThrow(/answered 404/);
    await expect(get(`${base}/loop`, signal())).rejects.toThrow(/too many times/);
    await expect(get(`${base}/big`, signal())).rejects.toThrow(/too big/);
    await expect(get(`${base}/inside`, signal())).rejects.toThrow(/public web/); // checked again after a redirect
    await expect(get('file:///etc/passwd', signal())).rejects.toThrow(/isn’t a web address/);
  });

  it('never reaches this server’s own network', async () => {
    const get = fetcher(isPublic);
    for (const u of [base, base.replace('127.0.0.1', 'localhost'), base.replace('127.0.0.1', '2130706433'), base.replace('127.0.0.1', '[::ffff:127.0.0.1]')]) await expect(get(`${u}/a.png`, signal())).rejects.toThrow(/public web/);
    for (const ip of ['10.1.2.3', '172.18.0.4', '192.168.1.1', '169.254.169.254', '100.100.1.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::']) expect(isPublic(ip), ip).toBe(false);
    for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111', '2001:4860:4860::8888']) expect(isPublic(ip), ip).toBe(true);
  });
});

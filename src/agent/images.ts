// Images an agent gives a tool: an icon, a cover, or ![caption](address) on a line of its own in Markdown. Quill makes no
// outside requests from the app, so each is fetched here, on the server, and kept as one of the person's own files
// (files.ts) before the tool runs; the tool then sees `quill-file:<id>`, as for an image already in Quill.
//   https://…  or http://…     fetched, from public addresses only (the server sits on a private network)
//   data:image/…;base64,…      as it is
//   <svg …>…</svg>             as it is (icons and covers)
//   quill-file:<id>            already in Quill: checked to be there
// What an image is comes from its bytes, never from what it's said to be.
import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { isFileId, MAX_SIZE, REF, sizeText } from '../lib/files';
import { ToolError } from './tools';

export interface Image { name: string; type: string; data: ArrayBuffer }
/** Where a person's images are kept (Accounts.images). */
export interface ImageStore { save(i: Image): Promise<string>; has(id: string): Promise<boolean>; drop(id: string): Promise<void> }
/** Gets a web address: its bytes, or a ToolError saying why not. */
export type Get = (url: string, signal: AbortSignal) => Promise<Uint8Array>;

const MAX_IMAGES = 20;
/** How long all of a call's images may take. */
const TIME_MS = 25_000;
const KINDS = 'PNG, JPEG, GIF, WebP, AVIF, BMP, ICO or SVG';

type Args = Record<string, unknown>;

/** An image line: `![caption](address)` alone on it, perhaps with a title. An address may have brackets in it. */
const LINE = /^( {0,3})!\[([^\]\n]*)\]\(<?((?:[^()\s<>]|\([^()\s]*\))+)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\)\s*$/;
const WEB = /^(https?:\/\/|data:)/i;
const isImageArg = (v: unknown): v is string => typeof v === 'string' && /^\s*(https?:\/\/|data:|<svg[\s>]|<\?xml|quill-file:)/i.test(v);

/** The lines of some Markdown, each with the image it is (if it's from outside Quill). Not those in a code block. */
function lines(md: string) {
  let fence = '';
  return md.replace(/\r\n?/g, '\n').split('\n').map((text) => {
    const f = /^\s*(?:>\s*)?(`{3,}|~{3,})/.exec(text)?.[1];
    if (f && (!fence || (f[0] === fence[0] && f.length >= fence.length))) { fence = fence ? '' : f; return { text }; }
    const m = fence ? null : LINE.exec(text);
    return m && WEB.test(m[3]) ? { text, image: { indent: m[1], caption: m[2], src: m[3] } } : { text };
  });
}
const texts = (a: Args) => [a, ...(Array.isArray(a.rows) ? a.rows : [])].filter((x): x is Args => !!x && typeof x === 'object' && typeof (x as Args).markdown === 'string');

/** Whether a call has images to bring into Quill (or, for an icon or cover, to check). */
export const hasImages = (a: Args) => isImageArg(a.icon) || isImageArg(a.cover) || texts(a).some((x) => lines(x.markdown as string).some((l) => l.image));

/**
 * Brings a call's images into Quill, then runs it with each as `quill-file:<id>`. An icon or cover that can't be had
 * fails the call; an address in the text stays a link, and `notes` says why. If the call fails, the images go again.
 */
export async function bringImages<T>(args: Args, store: ImageStore, job: (args: Args) => Promise<T>, get: Get = fetchPublic): Promise<T & { notes: string[] }> {
  const signal = AbortSignal.timeout(TIME_MS);
  const saved: string[] = [];
  const notes: string[] = [];
  const done = new Map<string, string>(); // the same image twice in a call is one file
  const bring = async (raw: string): Promise<string> => {
    const src = raw.trim();
    const have = done.get(src);
    if (have) return have;
    if (src.startsWith(REF)) {
      const id = src.slice(REF.length);
      if (!isFileId(id) || !await store.has(id)) throw new ToolError(`There’s no file ${src} in Quill.`);
      done.set(src, src);
      return src;
    }
    if (saved.length >= MAX_IMAGES) throw new ToolError(`At most ${MAX_IMAGES} images a call.`);
    const id = await store.save(await readImage(src, get, signal));
    saved.push(id);
    done.set(src, REF + id);
    return REF + id;
  };
  const inText = async (md: string) => {
    const out: string[] = [];
    for (const l of lines(md)) {
      if (!l.image) { out.push(l.text); continue; }
      try {
        // Blank lines around it, so it's a block and not part of the paragraph beside it.
        out.push('', `${l.image.indent}![${l.image.caption}](${await bring(l.image.src)})`, '');
      } catch (e) {
        if (!(e instanceof ToolError) || !/^http/i.test(l.image.src)) throw e;
        notes.push(e.message);
        out.push(l.text);
      }
    }
    return out.join('\n');
  };
  try {
    const a: Args = { ...args };
    for (const k of ['icon', 'cover']) if (isImageArg(a[k])) a[k] = await bring(a[k]);
    if (typeof a.markdown === 'string') a.markdown = await inText(a.markdown);
    if (Array.isArray(a.rows)) {
      const rows: unknown[] = [];
      for (const r of a.rows) rows.push(r && typeof r === 'object' && typeof (r as Args).markdown === 'string' ? { ...r, markdown: await inText((r as Args).markdown as string) } : r);
      a.rows = rows;
    }
    return { ...await job(a), notes };
  } catch (e) {
    await Promise.all(saved.map((id) => store.drop(id).catch(() => {})));
    throw e;
  }
}

async function readImage(src: string, get: Get, signal: AbortSignal): Promise<Image> {
  const web = /^https?:/i.test(src);
  const short = src.length > 100 ? `${src.slice(0, 100)}…` : src;
  const bytes = web ? await get(src, signal) : /^data:/i.test(src) ? dataUrl(src) : new TextEncoder().encode(src);
  if (bytes.length > MAX_SIZE) throw tooBig(short);
  const type = sniff(bytes);
  if (!type) throw new ToolError(`${short} isn’t an image Quill can show (${KINDS}).`);
  const ext = type === 'image/svg+xml' ? 'svg' : type === 'image/x-icon' ? 'ico' : type.slice(6);
  const last = web ? decode(new URL(src).pathname.split('/').pop() ?? '').replace(/[^\p{L}\p{N}._ -]/gu, '').slice(-100) : '';
  const name = /\.\w{2,5}$/.test(last) ? last : `${last || 'image'}.${ext}`;
  const data = type === 'image/svg+xml' ? standalone(bytes) : bytes;
  return { name, type, data: data.slice().buffer as ArrayBuffer };
}

const tooBig = (what: string) => new ToolError(`${what} is too big: images can be up to ${sizeText(MAX_SIZE)}.`);
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

function dataUrl(src: string): Uint8Array {
  const m = /^data:([^,]*),([\s\S]*)$/i.exec(src);
  if (!m) throw new ToolError('That data: URL has no data in it.');
  return /;\s*base64\s*$/i.test(m[1]) ? new Uint8Array(Buffer.from(decode(m[2]), 'base64')) : new TextEncoder().encode(decode(m[2]));
}

/** What kind of image some bytes are, of those every browser Quill runs in can show. */
export function sniff(b: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  const starts = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (text(0, 4) === 'GIF8') return 'image/gif';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(4, 8) === 'ftyp' && /avi[fs]/.test(text(8, 40))) return 'image/avif';
  if (text(0, 2) === 'BM' && b.length > 26) return 'image/bmp';
  if (starts(0, 0, 1, 0) && b.length > 22) return 'image/x-icon';
  const head = new TextDecoder().decode(b.subarray(0, 4096)).replace(/^\uFEFF/, '');
  return /^\s*(?:<\?xml[^>]*>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg[^>[]*(?:\[[^\]]*\])?[^>]*>\s*)*<svg[\s>]/i.test(head) ? 'image/svg+xml' : null;
}

/** An SVG shown as an image needs its namespace, which one written for a web page leaves out. */
function standalone(b: Uint8Array): Uint8Array {
  const s = new TextDecoder().decode(b);
  const tag = /<svg\b[^>]*>/i.exec(s)?.[0] ?? '';
  return /\sxmlns\s*=/.test(tag) ? b : new TextEncoder().encode(s.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"'));
}

// ---------- the web ----------

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) PRIVATE.addSubnet(net, bits, 'ipv4');
// IPv6 is the other way round: only global addresses (2000::/3), less those that stand for an IPv4 one or are for examples.
const GLOBAL6 = new BlockList();
GLOBAL6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]] as const) PRIVATE.addSubnet(net, bits, 'ipv6');

/** Whether an address is on the public internet, so not this server, its neighbours or the home network. */
export function isPublic(ip: string): boolean {
  const v = isIP(ip);
  return v === 4 ? !PRIVATE.check(ip, 'ipv4') : v === 6 ? GLOBAL6.check(ip, 'ipv6') && !PRIVATE.check(ip, 'ipv6') : false;
}

class NotPublic extends Error {}

/** Looks a name up as Node does, but only gives addresses that are `allowed`. The connection is made to what it gives, so a name
 *  can't answer with one address to be checked and another to be used. */
const checkedLookup = (allowed: (ip: string) => boolean): LookupFunction => (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, '', 0);
    const ok = found.filter((a) => allowed(a.address));
    if (!ok.length) return done(new NotPublic(), '', 0);
    if (options.all) done(null, ok); else done(null, ok[0].address, ok[0].family);
  });
};

/** Gets a web address, following up to five redirects, each only if the address it leads to is `allowed`. */
export const fetcher = (allowed: (ip: string) => boolean): Get => async (address, signal) => {
  const short = address.length > 200 ? `${address.slice(0, 200)}…` : address;
  let url = URL.parse(address);
  for (let hop = 0; hop <= 5; hop++) {
    if (!url || !/^https?:$/.test(url.protocol)) throw new ToolError(`${short} isn’t a web address.`);
    let got: Uint8Array | URL;
    try { got = await once(url, signal, allowed); } catch (e) {
      if (e instanceof ToolError) throw e;
      if (e instanceof NotPublic) throw new ToolError(`${short} isn’t on the public web, so Quill won’t fetch it.`);
      throw new ToolError(`${short} couldn’t be fetched${signal.aborted ? ' in time' : ` (${(e as { code?: string }).code ?? (e as Error).message})`}.`);
    }
    if (got instanceof Uint8Array) return got;
    url = got;
  }
  throw new ToolError(`${short} redirects too many times.`);
};
const fetchPublic = fetcher(isPublic);

/** One request: the body, or where it redirects to. */
function once(url: URL, signal: AbortSignal, allowed: (ip: string) => boolean): Promise<Uint8Array | URL> {
  return new Promise((ok, fail) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !allowed(host)) return fail(new NotPublic()); // an address isn't looked up
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = request(url, { lookup: checkedLookup(allowed), signal, agent: false, headers: { Accept: 'image/*,*/*;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible; Quill)' } }, (res) => {
      const status = res.statusCode ?? 0;
      const to = status >= 300 && status < 400 && res.headers.location ? URL.parse(res.headers.location, url) : null;
      if (to) { res.destroy(); return ok(to); }
      if (status !== 200) { res.destroy(); return fail(new ToolError(`${url.host} answered ${status} for that image.`)); }
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_SIZE) { res.destroy(); fail(tooBig('That image')); return; }
        parts.push(c);
      });
      res.on('end', () => ok(new Uint8Array(Buffer.concat(parts))));
      res.on('error', fail);
    });
    req.on('error', fail);
    req.end();
  });
}

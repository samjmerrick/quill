import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getPocketBase } from '../pocketbase.mjs';

export const GOOD = 'a long invented password';
export const OWNER = 'owner@example.com';
const hooks = join(import.meta.dirname, 'hooks');
const program = process.env.PB_BIN ?? await getPocketBase(process.env.PB_CACHE ?? join(tmpdir(), 'pocketbase'));

const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

/** A PocketBase with this folder's hooks and an empty (or given) data folder. `proxied` visitors choose their address. */
export async function server(t, { env = {}, limits, dir = mkdtempSync(join(tmpdir(), 'session-test-')), keep = false } = {}) {
  const port = await freePort();
  const at = `http://127.0.0.1:${port}`; // where the tests connect
  const site = env.PUBLIC_URL ?? `http://localhost:${port}`; // where the browser thinks it is
  const environment = { PATH: process.env.PATH, PUBLIC_URL: site, TEST_LIMITS: JSON.stringify(limits ?? {}), TRUSTED_PROXY: '1', ...env };
  const flags = [`--dir=${dir}`, `--hooksDir=${hooks}`, `--migrationsDir=${join(dir, 'none')}`, '--hooksWatch=false', '--automigrate=false', '--dev=false'];
  let log = '';
  const child = spawn(program, ['serve', `--http=127.0.0.1:${port}`, ...flags], { env: environment });
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const ended = new Promise((resolve) => { child.on('exit', (code) => resolve(code)); });
  const stop = async () => { child.kill(); await ended; };
  t.after(async () => { await stop(); if (!keep) rmSync(dir, { recursive: true, force: true }); });
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    if ((await fetch(`${at}/api/health`).catch(() => null))?.ok) break;
    await new Promise((r) => setTimeout(r, 50));
  }

  const code = () => /\n {4}([A-Z0-9-]{14})\n/.exec(log)?.[1];
  const command = (...args) => {
    try { return { out: execFileSync(program, [...args, ...flags], { env: environment, encoding: 'utf8' }), code: 0 }; } catch (e) { return { out: `${e.stdout}${e.stderr}`, code: e.status }; }
  };
  const people = (...args) => command('people', ...args);

  function browser({ address = '203.0.113.1', headers: always = {} } = {}) {
    const jar = new Map(), ages = new Map();
    /** `origin: null` sends none, as no page of this site would. */
    async function go(path, { form, json, method = form || json ? 'POST' : 'GET', headers = {}, origin = site, signal } = {}) {
      const body = form ? new URLSearchParams(form) : json && JSON.stringify(json);
      const res = await fetch(`${at}${path}`, {
        method, body, signal, redirect: 'manual',
        headers: {
          ...(jar.size ? { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(method !== 'GET' && origin ? { origin } : {}),
          'x-forwarded-for': address, ...(json ? { 'content-type': 'application/json' } : {}), ...always, ...headers,
        },
      });
      for (const c of res.headers.getSetCookie()) {
        const [, name, value, age] = /^([^=]+)=([^;]*);.*Max-Age=(\d+)/.exec(c);
        ages.set(name, Number(age));
        if (age === '0') jar.delete(name); else jar.set(name, value);
      }
      return res;
    }
    return {
      jar, ages, go,
      who: async () => { const res = await go('/auth/me'); return res.ok ? res.json() : null; },
      signIn: (email, password, next = '/') => go('/auth/sign-in', { form: { email, password, next } }),
      notes: async () => (await go('/api/collections/notes/records')).json(),
      note: async (text, init) => go('/api/collections/notes/records', { json: { text, user: (await (await go('/auth/me')).json()).id }, ...init }),
    };
  }
  /** Make the first owner and return their browser. */
  async function claim(email = OWNER, password = GOOD) {
    const b = browser();
    const res = await b.go('/auth/setup', { form: { code: code(), email, 'new-password': password } });
    if (res.headers.get('location') !== '/') throw new Error(await res.text());
    return b;
  }
  const tokenIn = (text) => /set-password\?token=([A-Za-z0-9]+)/.exec(text)?.[1];
  const useLink = (b, token, password = GOOD) => b.go('/auth/set-password', { form: { token, 'new-password': password } });
  /** Add someone as the owner would, and return the browser they chose a password in. */
  async function join_(owner, email, role = 'member') {
    const page = await (await owner.go('/auth/people/add', { form: { 'person-email': email, role } })).text();
    const b = browser();
    const res = await useLink(b, tokenIn(page));
    if (res.status !== 303) throw new Error(await res.text());
    return b;
  }
  const dump = async () => (await fetch(`${at}/test/dump`)).json();
  return { at, site, dir, child, ended, stop, log: () => log, code, command, people, browser, claim, join: join_, tokenIn, useLink, dump };
}

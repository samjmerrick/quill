// Quill's settings, all from environment variables (docs/hosting.md, "Settings"). Empty ones count as unset, as Compose passes them.
import { isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';

const DEFAULT_REDIRECTS = 'https://claude.ai/api/mcp/auth_callback https://claude.com/api/mcp/auth_callback http://localhost:* http://127.0.0.1:*';

/** An address an agent may ask for its code to be sent to: one whole address, or any port and path of this device. */
export type Redirect = { href: string; origin: string } | { host: string };

export interface Settings {
  /** Where people open Quill: scheme and host, with no path. */
  publicUrl: string;
  port: number;
  dataDir: string;
  label: string;
  demo: boolean;
  adminUi: boolean;
  proxies: number;
  proxyHeader: string;
  redirects: Redirect[];
}

export function readSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  const get = (name: string) => env[name]?.trim() || undefined;
  const flag = (name: string) => {
    const v = (get(name) ?? '0').toLowerCase();
    if (['1', 'true', 'yes', 'on'].includes(v)) return true;
    if (['0', 'false', 'no', 'off'].includes(v)) return false;
    throw new Error(`${name} must be 1 or 0`);
  };
  const port = Number(get('PORT') ?? 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a port number');
  const url = URL.parse(get('PUBLIC_URL') ?? `http://localhost:${port}`);
  if (!url || !/^https?:$/.test(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username) {
    throw new Error('PUBLIC_URL must be an address such as https://quill.example.com, with no path');
  }
  const told = (get('TRUSTED_PROXY') ?? '0').toLowerCase();
  const proxies = ({ true: 1, false: 0 } as Record<string, number>)[told] ?? Number(told);
  if (!Number.isInteger(proxies) || proxies < 0 || proxies > 10) throw new Error('TRUSTED_PROXY must be the number of proxies in front of Quill');
  return {
    publicUrl: url.origin, port, proxies,
    proxyHeader: (get('TRUSTED_PROXY_HEADER') ?? 'x-forwarded-for').toLowerCase(),
    dataDir: get('DATA_DIR') ?? '/data',
    label: get('INSTANCE_LABEL') ?? '',
    demo: flag('DEMO'),
    adminUi: flag('ADMIN_UI'),
    redirects: parseRedirects(get('MCP_REDIRECT_URLS')),
  };
}

/** MCP_REDIRECT_URLS: whole https addresses, or http://localhost:* and http://127.0.0.1:* for any port and path there. */
export function parseRedirects(text = DEFAULT_REDIRECTS): Redirect[] {
  return text.split(/[\s,]+/).filter(Boolean).map((entry) => {
    const any = /^http:\/\/(localhost|127\.0\.0\.1):\*$/.exec(entry);
    if (any) return { host: any[1] };
    const u = URL.parse(entry);
    const local = u?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
    if (!u || entry.includes('#') || u.username || u.password || !(u.protocol === 'https:' || local)) {
      throw new Error(`MCP_REDIRECT_URLS: "${entry}" must be a whole https address, or http://localhost:* or http://127.0.0.1:*`);
    }
    return { href: u.href, origin: u.origin };
  });
}

export function redirectAllowed(rules: Redirect[], uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500 || !/^[\x21-\x7e]+$/.test(uri) || uri.includes('#')) return false;
  const u = URL.parse(uri);
  if (!u || u.username || u.password) return false;
  return rules.some((r) => ('host' in r ? u.protocol === 'http:' && u.hostname === r.host : u.href === r.href));
}

/**
 * The visitor's address. A header is believed only when TRUSTED_PROXY says how many proxies stand in front: each adds
 * the address it saw to the end, so the nth from the end is the last one to trust. Anything before it could have been
 * typed by the visitor.
 */
export function clientAddress(req: IncomingMessage, s: Pick<Settings, 'proxies' | 'proxyHeader'>): string {
  const socket = (req.socket.remoteAddress ?? '').replace(/^::ffff:(?=\d+\.)/, '');
  if (!s.proxies) return socket;
  const raw = req.headers[s.proxyHeader];
  const seen = (Array.isArray(raw) ? raw.join(',') : raw ?? '').split(',').map((a) => a.trim()).filter(Boolean);
  const said = (seen.at(-s.proxies) ?? '').replace(/^::ffff:(?=\d+\.)/, '');
  return isIP(said) ? said : socket;
}

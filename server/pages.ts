// The pages this server draws itself, for connecting agents: forms that work without script, in the look of the sign-in pages.
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const hidden = (name: string, value: unknown) => `<input type="hidden" name="${name}" value="${esc(value)}">`;

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
// Quill's own colours (src/styles.css).
const CSS = `:root{color-scheme:light dark;--bg:#f6f6f5;--card:#fff;--ink:#1d1d1c;--muted:#6b6b69;--line:#d6d6d3;--accent:#1d1d1c;--on:#fff;--link:#4a6777}
@media (prefers-color-scheme:dark){:root{--bg:#191919;--card:#232323;--ink:#d6d6d6;--muted:#a0a0a0;--line:#3d3d3d;--accent:#d6d6d6;--on:#1e1e1e;--link:#8aa6b5}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 ${SANS};-webkit-text-size-adjust:100%}
main{max-width:380px;margin:0 auto;padding:max(24px,8vh,env(safe-area-inset-top)) 18px 32px;overflow-wrap:anywhere}
h1{font-weight:600;line-height:1.2;letter-spacing:-.01em}
h1{font-size:26px;margin:0 0 8px}
ul{padding-left:20px}
li{margin:4px 0}
.note,.hint{color:var(--muted)}
.note{margin:0 0 18px}
.hint{font-size:14px;margin:12px 0 0}
.tag{display:block;width:fit-content;margin:0 auto 16px;padding:2px 10px;border:1px solid var(--line);border-radius:99px;font-size:13px;color:var(--muted)}
.main{display:block;width:100%;min-height:50px;margin-top:10px;padding:8px 14px;border:1px solid var(--accent);border-radius:12px;background:var(--accent);color:var(--on);font:600 16px/1.25 ${SANS};cursor:pointer}
.second{background:none;color:var(--ink);border-color:var(--line)}
.main:focus-visible,a:focus-visible{outline:3px solid var(--link);outline-offset:2px}
a{color:var(--link);font-weight:500}`;

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store, no-transform', // no-transform: proxies such as Cloudflare rewrite email addresses in pages
  'Content-Security-Policy': `default-src 'none'; style-src 'sha256-${createHash('sha256').update(CSS).digest('base64')}'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin', // with no-referrer, browsers would send "Origin: null" with our own forms
};

export interface Page { title: string; body: string; status?: number; headers?: Record<string, string> }

export function sendPage(res: ServerResponse, label: string, { title, body, status = 200, headers = {} }: Page) {
  res.writeHead(status, { ...HEADERS, ...headers }).end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · Quill</title>
<link rel="icon" href="/icon.svg?v=2">
<style>${CSS}</style>
</head>
<body>
<main>
${label ? `<span class="tag">${esc(label)}</span>\n` : ''}<h1>${esc(title)}</h1>
${body}
</main>
</body>
</html>`);
}

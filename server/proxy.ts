// Passes a request on to the PocketBase inside (its API, and the sign-in pages of session/), and its answer back, as they come: live updates, uploads and downloads
// are streamed, never held. What PocketBase is told about the visitor is only what this server worked out itself.
import { request, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { clientAddress, type Settings } from './settings';

/** About this connection rather than the message. */
const HOP = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
/** Said by this server only, so a visitor can't. */
const OURS = /^(x-real-ip|x-forwarded-.*|forwarded|x-quill-internal)$/;

export function forwarded(req: IncomingMessage, s: Settings): IncomingHttpHeaders {
  const named = String(req.headers.connection ?? '').toLowerCase().split(',').map((h) => h.trim());
  const headers: IncomingHttpHeaders = {};
  for (const [name, value] of Object.entries(req.headers)) if (!HOP.includes(name) && !named.includes(name) && !OURS.test(name)) headers[name] = value;
  // Kept, or a body without a length would run into the next request.
  if (req.headers['transfer-encoding']) headers['transfer-encoding'] = 'chunked';
  const at = new URL(s.publicUrl);
  return { ...headers, 'x-real-ip': clientAddress(req, s), 'x-forwarded-proto': at.protocol.slice(0, -1), 'x-forwarded-host': at.host };
}

export function proxy(req: IncomingMessage, res: ServerResponse, to: string, path: string, s: Settings) {
  const onward = request(`${to}${path}`, { method: req.method, headers: forwarded(req, s), agent: false }, (answer) => {
    const headers: Record<string, string | string[]> = {};
    for (const [name, values] of Object.entries(answer.headersDistinct)) if (!HOP.includes(name) && values) headers[name] = values.length > 1 ? values : values[0];
    res.writeHead(answer.statusCode ?? 502, headers);
    res.flushHeaders(); // a live stream has headers long before it has anything to say
    answer.on('error', () => res.destroy());
    answer.pipe(res);
  });
  onward.on('error', () => {
    if (res.headersSent) return void res.destroy();
    res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"status":502,"message":"The database didn’t answer.","data":{}}');
  });
  res.on('close', () => onward.destroy()); // the visitor has gone, or it's done
  req.on('error', () => onward.destroy());
  req.pipe(onward);
}

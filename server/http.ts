// Reading and answering requests.
import type { IncomingMessage, ServerResponse } from 'node:http';

export class TooLarge extends Error {}

export async function body(req: IncomingMessage, max: number): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req as AsyncIterable<Buffer>) {
    size += c.length;
    if (size > max) throw new TooLarge();
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export const json = (res: ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) =>
  void res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }).end(JSON.stringify(data));

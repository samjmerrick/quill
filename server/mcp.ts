// Quill's tools for any agent that speaks MCP (Model Context Protocol) over HTTP: one JSON-RPC message per POST, with
// nothing kept between them (the "streamable HTTP" transport, answering in JSON). `run` runs a tool as the person whose
// PocketBase token came with the request.
import { INSTRUCTIONS, ToolError, TOOLS } from '../src/agent/tools';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
/** Tools are listed as quill_<name>, as the instructions call them, so they stand apart from other servers' tools. */
const PREFIX = 'quill_';

type Message = Record<string, unknown>;
export type Run = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** The answer to a message, or null for a notification, which has none. A person's mistakes are told to the agent;
 *  anything else `run` throws (signed out, no database) is for the caller. `origin` is where people open Quill. */
export async function answer(m: Message, run: Run, origin: string): Promise<Message | null> {
  if (m.id === undefined || m.id === null) return null;
  const params = (m.params ?? {}) as Record<string, unknown>;
  const ok = (result: unknown): Message => ({ jsonrpc: '2.0', id: m.id, result });
  const fail = (code: number, message: string): Message => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  switch (m.method) {
    case 'initialize': return ok({
      protocolVersion: VERSIONS.includes(String(params.protocolVersion)) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} }, instructions: INSTRUCTIONS,
      serverInfo: { name: 'quill', title: 'Quill', version: '1', websiteUrl: origin, icons: [{ src: `${origin}/icon-192.png`, mimeType: 'image/png', sizes: ['192x192'] }] },
    });
    case 'ping': return ok({});
    case 'tools/list': return ok({
      tools: TOOLS.map((t) => ({
        name: PREFIX + t.name, description: t.description, inputSchema: t.inputSchema,
        annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive },
      })),
    });
    case 'tools/call': {
      const name = String(params.name ?? '').replace(PREFIX, '');
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `No tool ${params.name}.`);
      const args = params.arguments;
      try {
        const result = await run(name, args && typeof args === 'object' && !Array.isArray(args) ? args as Record<string, unknown> : {});
        return ok({ content: [{ type: 'text', text: JSON.stringify(result) }] });
      } catch (e) {
        if (e instanceof ToolError) return ok({ content: [{ type: 'text', text: e.message }], isError: true });
        throw e;
      }
    }
    default: return fail(-32601, `No method ${m.method}.`);
  }
}

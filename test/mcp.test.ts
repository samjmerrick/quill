import { describe, expect, it } from 'vitest';
import { ToolError, TOOLS } from '../src/agent/tools';
import { answer } from '../server/mcp';

const ask = (method: string, params?: unknown, run = async (name: string, args: unknown): Promise<unknown> => ({ name, args })) =>
  answer({ jsonrpc: '2.0', id: 1, method, params }, run, 'https://notes.example.com') as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('the MCP server', () => {
  it('introduces itself in a version it shares with the client, and answers no notification', async () => {
    expect((await ask('initialize', { protocolVersion: '2025-03-26' })).result).toMatchObject({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { websiteUrl: 'https://notes.example.com', icons: [{ src: 'https://notes.example.com/icon-192.png' }] } });
    expect((await ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toMatch(/^2025-/);
    expect(await answer({ jsonrpc: '2.0', method: 'notifications/initialized' }, async () => 1, '')).toBeNull();
    expect((await ask('resources/list')).error.code).toBe(-32601);
  });

  it('lists every tool and runs them by the names it lists, telling mistakes to the agent', async () => {
    const { tools } = (await ask('tools/list')).result;
    expect(tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => `quill_${t.name}`));
    expect(tools.find((t: { name: string }) => t.name === 'quill_read_page').inputSchema.properties).toHaveProperty('workspace');
    expect(JSON.parse((await ask('tools/call', { name: 'quill_search', arguments: { query: 'x' } })).result.content[0].text)).toEqual({ name: 'search', args: { query: 'x' } });
    expect((await ask('tools/call', { name: 'nope' })).error.code).toBe(-32602);
    expect((await ask('tools/call', { name: 'quill_search' }, async () => { throw new ToolError('Say what.'); })).result).toEqual({ content: [{ type: 'text', text: 'Say what.' }], isError: true });
    await expect(ask('tools/call', { name: 'quill_search' }, async () => { throw new Error('broken'); })).rejects.toThrow('broken');
  });
});

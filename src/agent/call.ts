// One call to a tool, however it came (server/main.ts): opens the notes it's for (accounts.ts), keeps the images it
// brings (images.ts), runs it (tools.ts) and waits for what it changed to be sent.
import type { Accounts } from './accounts';
import { bringImages, hasImages } from './images';
import { run, ToolError, TOOLS } from './tools';

const SPECS = new Map(TOOLS.map((t) => [t.name, t]));
export const isTool = (name: string) => SPECS.has(name);

/** Runs a tool as the person `token` belongs to. `url` makes a page's link. */
export async function call(accounts: Accounts, token: string, name: string, args: Record<string, unknown>, url: (id: string) => string): Promise<Record<string, unknown>> {
  const spec = SPECS.get(name);
  if (!spec) throw new ToolError(`No tool ${name}.`);
  if (name === 'list_workspaces') return { workspaces: (await accounts.workspaces(token)).map((w) => ({ id: w.id, name: w.name, owner: w.ownerEmail })) };
  const { workspace, ...rest } = args;
  const where = typeof workspace === 'string' ? workspace : '';
  const job = (a: Record<string, unknown>) => accounts.use(token, (notes) => run(notes, name, a, url), !spec.readOnly, where);
  const { result: made, sent, notes } = !spec.readOnly && hasImages(rest) ? await bringImages(rest, await accounts.images(token, where), job) : { ...await job(rest), notes: [] };
  const result = notes.length ? { ...made, images_left_as_links: notes } : made;
  return sent ? result : { ...result, warning: 'Saved on the server but not yet sent to the database; it will be sent shortly.' };
}

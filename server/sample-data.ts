// quill sample-data: fills an empty data folder with invented notes and one account, which DEMO=1 then signs everyone in to.
// PocketBase marks the database as made for this (session/), and the demo opens no other. The notes are made with the
// agents' own tools, so they're what Quill would have made.
import { EventSource } from 'eventsource';
import { Accounts } from '../src/agent/accounts';
import { call } from '../src/agent/call';
import { fill } from '../src/agent/sample';
import { INTERNAL, places, startDatabase } from './pocketbase';
import { readSettings } from './settings';

(globalThis as { EventSource?: unknown }).EventSource ??= EventSource;

const settings = { ...readSettings({ ...process.env, DEMO: '' }) };
const db = await startDatabase(settings, places(), { DEMO: '' }).catch((e) => { console.error((e as Error).message); process.exit(1); });
let code = 0;
try {
  const res = await fetch(`${db.url}/internal/sample`, { method: 'POST', headers: { [INTERNAL]: db.key, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? `PocketBase said ${res.status}`);
  const { token } = await res.json() as { token: string };
  const accounts = new Accounts({ pbUrl: db.url });
  await fill((tool, args) => call(accounts, token, tool, args, (id) => id));
  await accounts.close();
  console.log('Made a sample account and its notes. Start Quill on this data with DEMO=1.');
} catch (e) {
  console.error(`No sample data was made: ${(e as Error).message}`);
  code = 1;
}
await db.stop();
process.exit(code);

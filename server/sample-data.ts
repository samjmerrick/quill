// quill sample-data: fills an empty data folder with invented notes and one account, which DEMO=1 then signs everyone in to.
// PocketBase marks the database as made for this (session/), and the demo opens no other. The notes are made with the
// agents' own tools, so they're what Quill would have made.
import { EventSource } from 'eventsource';
import { Accounts } from '../src/agent/accounts';
import { call } from '../src/agent/call';
import { INTERNAL, places, startDatabase } from './pocketbase';
import { readSettings } from './settings';

(globalThis as { EventSource?: unknown }).EventSource ??= EventSource;

const cover = (a: string, b: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400"><rect width="1200" height="400" fill="${a}"/><path d="M0 300Q300 180 600 280T1200 240V400H0Z" fill="${b}"/></svg>`;

async function fill(make: (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>) {
  const page = async (args: Record<string, unknown>) => ((await make('create_page', args)).made as { id: string }).id;
  const garden = await page({
    title: 'Allotment', icon: '🌱', cover: cover('#dfe7d3', '#8fa876'),
    markdown: `Plot 14 gets the sun until about four. **Beans** did best along the north fence, so they go there again.

## This month

- [x] Order seed potatoes
- [x] Wash the pots
- [ ] Mend the cold frame
- [ ] Turn the compost

> 💡 Water in the morning: the slugs come out at night.
`,
  });
  await make('create_database', {
    parent: garden, title: 'Planting', icon: '🥕',
    columns: [{ name: 'When', type: 'date' }, { name: 'Bed', type: 'choice', options: ['North', 'South', 'Frame'] }, { name: 'Plants', type: 'number' }, { name: 'Sown', type: 'checkbox' }],
    rows: [
      { title: 'Broad beans', values: { When: '2027-02-20', Bed: 'North', Plants: 24, Sown: true } }, { title: 'Lettuce', values: { When: '2027-03-01', Bed: 'Frame', Plants: 12, Sown: true } },
      { title: 'Early carrots', values: { When: '2027-03-14', Bed: 'South', Plants: 60 } }, { title: 'Potatoes', values: { When: '2027-04-02', Bed: 'South', Plants: 18 } },
      { title: 'Courgettes', values: { When: '2027-04-25', Bed: 'Frame', Plants: 4 } },
    ],
  });
  const trip = await page({
    title: 'A week in the hills', icon: '⛰️', cover: cover('#d5dfe6', '#7b95a5'),
    markdown: `Five days on foot, two of them wet if the last trip is anything to go by.

## Plan

1. Train to the coast
2. Walk inland along the river
3. Two nights at the hostel

## To pack

- [ ] Map and compass
- [ ] Stove
- [x] Waterproofs
`,
  });
  await page({ parent: trip, title: 'Route notes', icon: '🗺️', markdown: 'The second day is the long one: about **19 km**, with no shop after the bridge.\n\n$$\n\\text{hours} \\approx \\frac{km}{4} + \\frac{climb}{600}\n$$\n' });
  await make('create_database', {
    title: 'Books', icon: '📚',
    columns: [{ name: 'Author', type: 'text' }, { name: 'Status', type: 'choice', options: ['To read', 'Reading', 'Done'] }, { name: 'Pages', type: 'number' }],
    rows: [
      { title: 'The Lantern Maker', values: { Author: 'A. Invented', Status: 'Done', Pages: 312 } }, { title: 'Salt Roads', values: { Author: 'B. Made-Up', Status: 'Reading', Pages: 448 } },
      { title: 'Notes on Rain', values: { Author: 'C. Nobody', Status: 'To read', Pages: 190 } }, { title: 'A Map of Small Rivers', values: { Author: 'D. Pretend', Status: 'To read', Pages: 264 } },
      { title: 'The Ninth Orchard', values: { Author: 'E. Fictional', Status: 'Done', Pages: 377 } },
    ],
  });
  await make('add_view', { database: 'Books', name: 'All books' });
  await make('add_view', { database: 'Books', name: 'Shelf', layout: 'board', board_by: 'Status', card_fields: ['Author', 'Pages'] });
  const board = await page({ title: 'Kitchen ideas', icon: '🧑‍🍳', whiteboard: true });
  const costs = await page({ title: 'What it costs', icon: '🧾', markdown: 'Less than a new kitchen.\n\n- [x] Paint: 30\n- [ ] Shelf and brackets: 45\n- [ ] Two lamps: 60\n' });
  await make('add_to_whiteboard', { board, items: [
    { type: 'text', text: 'What would make it nicer?', x: 0, y: -90, w: 420, h: 40 },
    { type: 'sticky', text: 'Shelf over the window', colour: 'yellow', x: 0, y: 0 }, { type: 'sticky', text: 'Warmer lights', colour: 'orange', x: 230, y: 0 }, { type: 'sticky', text: 'Move the bins', colour: 'green', x: 460, y: 0 },
    { type: 'shape', shape: 'ellipse', text: 'This weekend', colour: 'blue', x: 210, y: 290, w: 220, h: 110 },
    { type: 'connector', from: '#1', to: '#4' }, { type: 'connector', from: '#2', to: '#4' }, { type: 'connector', from: '#3', to: '#4', dash: true },
    { type: 'card', page: costs, full: true, x: 700, y: 0, w: 320, h: 300 },
  ] });
  await make('move_page', { page: costs, parent: board }); // its card is there already, so it gets no other
  await page({ title: 'Welcome', icon: '👋', markdown: 'These notes are invented, so change anything you like.\n\n- Type `/` for blocks, or write Markdown\n- Press **S** to search and **N** for a new note\n' });
}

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

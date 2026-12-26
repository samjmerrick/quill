// Opens the demo's own server (server.ts) before the app asks it anything, with the sample notes on a first visit.
import { DemoServer } from './server';

const PERSON = 'quill-demo:person';
let server: DemoServer | null = null;

/** Whose notes these are: someone new each time the demo is started again, so nothing of before can turn up in it. */
function person(): string {
  const had = localStorage.getItem(PERSON);
  if (had) return had;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => (b % 36).toString(36)).join('');
  localStorage.setItem(PERSON, id);
  return id;
}

/** Deletes what's left from before the last time it was started again. */
async function tidy(keep: string) {
  for (const { name } of await indexedDB.databases?.() ?? []) if (name?.startsWith('quill-') && !name.includes(keep)) indexedDB.deleteDatabase(name);
}

export async function startDemo() {
  const me = person();
  void tidy(me).catch(() => {});
  const seed = async () => (await import('./seed')).seed(me);
  const s = server = await DemoServer.open(me, seed, () => location.replace('/'));
  const outside = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    return url.origin === location.origin && DemoServer.answers(url.pathname) ? s.fetch(input, init) : outside(input, init);
  };
  window.EventSource = function () { return s.stream(); } as unknown as typeof EventSource;
}

/** Clears everything written in the demo, in every tab, and brings the sample notes back. */
export function startAgain() {
  localStorage.clear();
  person(); // before the other tabs look
  server?.restart();
  location.replace('/');
}

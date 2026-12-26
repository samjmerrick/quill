// Who is signed in, and the layout around the pages.
import { useEffect, useRef, useState } from 'preact/hooks';
import { goToSignIn, onRefused, signedInAs, who } from '../lib/pb';
import { byRecent, children, inTrash } from '../lib/notes';
import { navigate, notePath, parse, usePath } from '../lib/router';
import { noteOpened, RECENTS } from '../lib/recents';
import { SessionCtx, useSession } from '../lib/session';
import { Spaces, SpacesCtx, useSpaces } from '../lib/spaces';
import { useShortcuts } from './keys';
import { Logo } from './icons';
import { Overlays, toast } from './overlay';
import { newNote } from './actions';
import { Sidebar } from './sidebar';
import { NoteView, SearchView, TrashView } from './views';

const WIDE = '(min-width: 800px)';

export function App() {
  const [user, setUser] = useState('');
  const [spaces, setSpaces] = useState<Spaces | null>(null);
  const [failed, setFailed] = useState('');

  // With no connection, it's whoever was signed in here last: their notes on this device open.
  useEffect(() => {
    who().then((a) => { if (a) { signedInAs(a); setUser(a.id); } else goToSignIn(); }, (e) => setFailed(String(e?.message ?? e)));
  }, []);

  useEffect(() => {
    if (!user) return;
    let s: Spaces | null = null;
    let gone = false;
    let asking = false;
    // The sign-in has ended while notes are open. They stay open, what's written is kept on this device, and it's sent
    // after signing in again.
    onRefused(() => {
      if (asking) return;
      asking = true;
      who().then((a) => {
        if (a && a.id !== user) location.reload(); // someone else has signed in, in another tab
        else if (!a) toast('Your sign-in has ended. What you write is kept on this device until you sign in again.', { label: 'Sign in', run: () => goToSignIn() }, true);
        else asking = false;
        setTimeout(() => { asking = false; }, 20_000); // said again if something else was said in its place
      }, () => { asking = false; });
    });
    (async () => {
      s = await Spaces.open(user);
      if (gone) { await s.close(); return; }
      setSpaces(s);
    })().catch((e) => setFailed(String(e?.message ?? e)));
    return () => { gone = true; setSpaces(null); if (s) void s.close(); };
  }, [user]);

  if (failed) return <div class="gate"><p class="err">Couldn't open your notes on this device: {failed}</p></div>;
  if (!spaces) return <div class="gate"><Logo size={40} /></div>;
  return (
    <SpacesCtx.Provider value={spaces}>
      <Shown />
    </SpacesCtx.Provider>
  );
}

/** The home that's shown: the private notes, or a workspace's. */
function Shown() {
  const spaces = useSpaces();
  return (
    <SessionCtx.Provider value={spaces.session} key={spaces.shown}>
      <Shell />
      <Overlays />
    </SessionCtx.Provider>
  );
}

function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches);
  useEffect(() => {
    const m = matchMedia(WIDE);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

const LAST_KEY = 'quill:last-note';
/** Remembered for each home, so going back to one opens it where it was left. */
const lastKey = (home: string) => (home ? `${LAST_KEY}:${home}` : LAST_KEY);
const lastNote = (home: string) => { try { return localStorage.getItem(lastKey(home)) ?? ''; } catch { return ''; } };

function Shell() {
  const path = usePath();
  const route = parse(path);
  const wide = useWide();
  const s = useSession();
  const spaces = useSpaces();
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState(false);
  useShortcuts(s, route);

  // There is no page for the top level: the app opens the note that was open last, else the most recent one, else
  // starts a new one (once caught up with the other devices, so a second device doesn't add its own).
  const t = s.read;
  const caught = s.sync.status !== 'connecting';
  const start = route.name === 'start' || (route.name === 'note' && caught && spaces.settled && !t.notes.has(route.id));
  // A link to a note in another workspace shows that workspace.
  const elsewhere = route.name === 'note' && !t.notes.has(route.id) ? spaces.homeOf(route.id) : undefined;
  useEffect(() => { if (elsewhere !== undefined) spaces.show(elsewhere); }, [elsewhere]);
  const creating = useRef(false);
  useEffect(() => {
    if (!start) { creating.current = false; return; }
    if (s !== spaces.session) return; // another home is about to be drawn in place of this one, and opens its own note
    const last = lastNote(spaces.shown);
    const target = t.notes.has(last) && !inTrash(t, last) ? last : [...children(t, '')].sort(byRecent)[0]?.id;
    if (target) navigate(notePath(target), true);
    else if (caught && !creating.current) { creating.current = true; newNote(s, '', true); }
  });
  const showing = route.name === 'note' && t.notes.has(route.id) ? route.id : '';
  useEffect(() => {
    if (!showing || s !== spaces.session) return;
    try { localStorage.setItem(lastKey(spaces.shown), showing); } catch { /* private mode */ }
    noteOpened(spaces.get('')!.sync.doc(RECENTS), spaces.shown, showing); // among the private notes, also a workspace's
  }, [showing]);
  useEffect(() => setDrawer(false), [path, wide]);

  const page = route.name === 'start' ? null
    : route.name === 'note' ? <NoteView id={route.id} wide={wide} menu={() => setDrawer(true)} key={route.id} />
    : route.name === 'search' ? <SearchView wide={wide} query={query} setQuery={setQuery} />
    : <TrashView wide={wide} />;
  return (
    <div class={`shell${wide ? ' wide' : ' narrow'}`}>
      {wide && <Sidebar route={route} />}
      <main class="main">{page}</main>
      {!wide && drawer && (
        <div class="drawer-layer"
          onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest('a.side-it, a.side-link, a.fav-link, button.side-it')) setDrawer(false); }}>
          <Sidebar route={route} drawer />
        </div>
      )}
    </div>
  );
}

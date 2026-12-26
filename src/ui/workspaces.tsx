// The workspaces' part of the screen: the switcher at the top of the sidebar, an invitation under it, and who's in a
// workspace. What they do is in lib/workspaces.ts; which are open on this device, in lib/spaces.ts.
import { useEffect, useRef, useState } from 'preact/hooks';
import { pb } from '../lib/pb';
import { navigate } from '../lib/router';
import { useSpaces, type Spaces } from '../lib/spaces';
import {
  accept, createWorkspace, deleteWorkspace, invitationLink, invite, readMembers, removeMember, renameWorkspace, type Invitation, type Member, type Workspace,
} from '../lib/workspaces';
import { Caret, Close, Copy, Lock, People, Plus } from './icons';
import { askName, confirmThen, openDialog, openMenu, toast, type Item } from './overlay';

const myEmail = () => (pb.authStore.record?.email as string | undefined) ?? '';

/** Shows a home ('' for the private notes) at the page that was open in it last. */
export function goTo(spaces: Spaces, home: string) {
  if (home === spaces.shown) return;
  spaces.show(home);
  navigate('/'); // the layout opens a note of the home that's shown now
}

/** What went wrong with something asked of the server, in words. */
function why(e: unknown, or: string) {
  const status = (e as { status?: number })?.status;
  return status === 0 ? 'You’re offline. Try again once you’re connected.' : or;
}

/** Changes something on the server, then reads the workspaces again. Says so if it didn't work. */
async function change(spaces: Spaces, run: () => Promise<unknown>, failed: string): Promise<boolean> {
  try {
    await run();
  } catch (e) {
    toast(why(e, failed));
    return false;
  }
  await spaces.refresh();
  return true;
}

export function Switcher() {
  const spaces = useSpaces();
  const here = spaces.joined.find((w) => w.id === spaces.shown);
  const open = (e: MouseEvent) => {
    const home = (id: string, label: string): Item => ({ label, icon: id ? <People /> : <Lock />, on: spaces.shown === id, run: () => goTo(spaces, id) });
    openMenu([
      home('', 'Private'),
      ...spaces.joined.map((w) => home(w.id, w.name)),
      ...(here ? [{ label: `People in ${here.name}…`, icon: <People />, line: true, run: () => openPeople(here.id) }] : []),
      { label: 'New workspace…', icon: <Plus />, line: !here, run: () => newWorkspace(spaces) },
      { label: 'Account…', icon: <Lock />, line: true, run: () => location.assign('/auth/account') },
    ], e.currentTarget as Element);
  };
  return (
    <button type="button" class="side-home" aria-label={`Workspace: ${here?.name ?? 'Private'}`} aria-haspopup="menu" onClick={open}>
      {here ? <People /> : <Lock />}<span class="ell">{here?.name ?? 'Private'}</span><Caret size={12} />
    </button>
  );
}

function newWorkspace(spaces: Spaces) {
  askName('New workspace', '', 'Create', async (name) => {
    let made: Workspace | undefined;
    const verified = await pb.collection('users').getOne(pb.authStore.record!.id, { requestKey: null }).then((r) => r.verified, () => true);
    const failed = verified ? 'Couldn’t make the workspace.' : 'You can’t make workspaces yet. Ask whoever runs this Quill for a password link, which confirms your address.';
    if (!(await change(spaces, async () => { made = await createWorkspace(pb, name); }, failed))) return;
    goTo(spaces, made!.id);
    openPeople(made!.id);
  });
}

/** The workspaces this person is invited to, each with its answer. */
export function Invitations() {
  const spaces = useSpaces();
  return <>{spaces.invitations.map((i) => <InvitationCard key={i.id} spaces={spaces} i={i} />)}</>;
}

function InvitationCard({ spaces, i }: { spaces: Spaces; i: Invitation }) {
  const [busy, setBusy] = useState(false);
  const answer = async (yes: boolean) => {
    setBusy(true);
    const done = await change(spaces, () => (yes ? accept(pb, i.id) : removeMember(pb, i.id)), 'That didn’t work. The invitation may have been taken back.');
    if (done && yes) goTo(spaces, i.workspace.id);
    setBusy(false);
  };
  return (
    <div class="invite-card" role="group" aria-label={`Invitation to ${i.workspace.name}`}>
      <div><b>{i.workspace.name}</b><p>{i.workspace.ownerEmail} invited you</p></div>
      <div class="invite-btns">
        <button type="button" class="btn pri" disabled={busy} onClick={() => void answer(true)}>Join</button>
        <button type="button" class="btn" disabled={busy} onClick={() => void answer(false)}>Decline</button>
      </div>
    </div>
  );
}

export const openPeople = (workspace: string) => openDialog((close) => <PeopleDialog id={workspace} close={close} />);

function PeopleDialog({ id, close }: { id: string; close: () => void }) {
  const spaces = useSpaces();
  const w = spaces.joined.find((x) => x.id === id);
  const [people, setPeople] = useState<Member[] | null>(null);
  const [err, setErr] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState({ email: '', url: '' });
  const input = useRef<HTMLInputElement>(null);
  const linkBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!matchMedia('(pointer: coarse)').matches) input.current?.focus(); }, []);
  // Read again each time the list of workspaces is, which is on every change to who is in them.
  useEffect(() => {
    let old = false;
    readMembers(pb, id).then((m) => { if (!old) { setPeople(m); setErr(''); } }, (e) => { if (!old) setErr(why(e, 'Couldn’t read who is in it.')); });
    return () => { old = true; };
  }, [id, spaces.reads]);
  if (!w) return <div><p class="modal-body">You’re not in this workspace any more.</p><div class="modal-foot"><button type="button" class="btn" onClick={close}>Close</button></div></div>;

  const getLink = async (p: Member) => {
    try { setLink({ email: p.email, url: await invitationLink(pb, p.id) }); } catch (e) { toast(why(e, 'Couldn’t make a link.')); }
  };
  const copy = async () => {
    linkBox.current?.select();
    try { await navigator.clipboard.writeText(link.url); toast('Copied'); } catch { toast('Copy the selected link'); }
  };
  const add = async (e: Event) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!to || busy) return;
    if (to === w.ownerEmail.toLowerCase() || people?.some((p) => p.email === to)) { toast(`${to} is already here`); return; }
    setBusy(true);
    if (await change(spaces, () => invite(pb, id, to), `Couldn’t invite ${to}.`)) { setEmail(''); toast(`Invited ${to}`); }
    setBusy(false);
  };
  const remove = (p: Member) => {
    const run = async () => { await change(spaces, () => removeMember(pb, p.id), `Couldn’t take ${p.email} out.`); };
    if (!p.joined) { void run(); return; }
    confirmThen(`Take ${p.email} out?`, `They won’t see anything in ${w.name} from now on. What they wrote stays.`, 'Take out', () => void run().then(() => openPeople(id)));
  };
  const mine = people?.find((p) => p.user === pb.authStore.record?.id);
  return (
    <div class="people">
      <h2 class="modal-title">People in {w.name}</h2>
      {w.mine && (
        <form class="people-add" onSubmit={(e) => void add(e)}>
          <input ref={input} class="field" type="email" required placeholder="Invite by email address" aria-label="Email address to invite" value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
          <button type="submit" class="btn pri" disabled={busy || !email.trim()}>Invite</button>
        </form>
      )}
      <ul class="people-list">
        <Person email={w.ownerEmail} is="Owner" />
        {people?.map((p) => <Person key={p.id} email={p.email} is={p.joined ? 'Joined' : 'Invited'} link={w.mine && !p.joined ? () => void getLink(p) : undefined} remove={w.mine ? () => remove(p) : undefined} />)}
      </ul>
      {link.url && people?.some((p) => p.email === link.email && !p.joined) && (
        <>
          <div class="people-add">
            <input ref={linkBox} class="field" readonly aria-label={`Invitation link for ${link.email}`} value={link.url} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" class="btn" onClick={() => void copy()}>Copy</button>
          </div>
          <p class="people-hint">Send this to {link.email}. It works once, for a week, and replaces any earlier link.</p>
        </>
      )}
      {err && <p class="people-err" role="alert">{err}</p>}
      <p class="people-hint">
        Everyone here can see and edit every note in {w.name}. Your private notes stay yours.
        {w.mine && ' Quill doesn’t send an email: they see the invitation when they sign in with that address. For someone new here, get a link to pass on.'}
      </p>
      <div class="modal-foot">
        <span class="people-own">
          {w.mine && <button type="button" class="btn" onClick={() => askName('Rename workspace', w.name, 'Rename', (name) => void change(spaces, () => renameWorkspace(pb, id, name), 'Couldn’t rename it.'))}>Rename</button>}
          {w.mine && <button type="button" class="btn danger" onClick={() => confirmThen(`Delete ${w.name}?`, 'Every note and file in it will be deleted, for everyone. This can’t be undone.', 'Delete workspace', () => void change(spaces, () => deleteWorkspace(pb, id), 'Couldn’t delete it.'))}>Delete workspace</button>}
          {!w.mine && mine && <button type="button" class="btn danger" onClick={() => confirmThen(`Leave ${w.name}?`, 'You won’t see its notes unless you’re invited again. What you wrote stays there.', 'Leave', () => void change(spaces, () => removeMember(pb, mine.id), 'Couldn’t leave it.'))}>Leave workspace</button>}
        </span>
        <button type="button" class="btn" onClick={close}>Done</button>
      </div>
    </div>
  );
}

function Person({ email, is, link, remove }: { email: string; is: string; link?: () => void; remove?: () => void }) {
  return (
    <li>
      <span class="avatar" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
      <span class="ell">{email}</span><span class="muted">{is}</span>
      {link && <button type="button" class="icon-btn" aria-label={`Get a link for ${email}`} title="Get a link to send them" onClick={link}><Copy size={14} /></button>}
      {remove && <button type="button" class="icon-btn" aria-label={`Remove ${email}`} title="Remove" onClick={remove}><Close size={14} /></button>}
    </li>
  );
}

/** Who sees what's put in a workspace, besides this person: "shared with …", once it's known. */
export function useSharedWith(list: Workspace[]): Map<string, string> {
  const [out, set] = useState(new Map<string, string>());
  const ids = list.map((w) => w.id).join();
  useEffect(() => {
    let old = false;
    for (const w of list) {
      readMembers(pb, w.id).then((m) => {
        const others = [w.ownerEmail, ...m.filter((p) => p.joined).map((p) => p.email)].filter((e) => e.toLowerCase() !== myEmail().toLowerCase());
        if (!old) set((was) => new Map(was).set(w.id, others.length ? `shared with ${others.join(', ')}` : 'only you so far'));
      }, () => { /* offline: just its name */ });
    }
    return () => { old = true; };
  }, [ids]);
  return out;
}

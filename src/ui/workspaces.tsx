// The workspaces' part of the sidebar: the switcher at its top, and an invitation under it. Who's in a workspace is in
// settings.tsx. What they do is in lib/workspaces.ts; which are open on this device, in lib/spaces.ts.
import { useEffect, useState } from 'preact/hooks';
import { pb } from '../lib/pb';
import { useSpaces, type Spaces } from '../lib/spaces';
import { accept, readMembers, removeMember, type Invitation, type Workspace } from '../lib/workspaces';
import { Caret, Gear, Lock, People, Plus } from './icons';
import { openMenu, type Item } from './overlay';
import { change, goTo, openSettings } from './settings';

const myEmail = () => (pb.authStore.record?.email as string | undefined) ?? '';

export function Switcher() {
  const spaces = useSpaces();
  const here = spaces.joined.find((w) => w.id === spaces.shown);
  const open = (e: MouseEvent) => {
    const home = (id: string, label: string): Item => ({ label, icon: id ? <People /> : <Lock />, on: spaces.shown === id, run: () => goTo(spaces, id) });
    openMenu([
      home('', 'Private'),
      ...spaces.joined.map((w) => home(w.id, w.name)),
      ...(here ? [{ label: `People in ${here.name}…`, icon: <People />, line: true, run: () => openSettings({ name: 'workspace', id: here.id }) }] : []),
      { label: 'New workspace…', icon: <Plus />, line: !here, run: () => openSettings({ name: 'new' }) },
      { label: 'Settings…', icon: <Gear />, line: true, run: () => openSettings() },
    ], e.currentTarget as Element);
  };
  return (
    <button type="button" class="side-home" aria-label={`Workspace: ${here?.name ?? 'Private'}`} aria-haspopup="menu" onClick={open}>
      {here ? <People /> : <Lock />}<span class="ell">{here?.name ?? 'Private'}</span><Caret size={12} />
    </button>
  );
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

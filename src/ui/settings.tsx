// The Settings window: this person's account and agents, and their workspaces with who is in each. An owner of this Quill
// also looks after the accounts of the people there. On a phone it fills the screen: first the list, then what's picked.
// What it does is in lib/account.ts and lib/workspaces.ts.
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  changePassword, deleteAccount, disconnectAgent, managesAccounts, passwordLink, readAgents, readPerson, setManages, signOut, type Agents, type Person as Account,
} from '../lib/account';
import { DEMO } from '../demo/demo';
import { pb } from '../lib/pb';
import { navigate } from '../lib/router';
import { useSpaces, type Spaces } from '../lib/spaces';
import {
  createWorkspace, deleteWorkspace, invitationLink, invite, readMembers, removeMember, renameWorkspace, type Member, type Workspace,
} from '../lib/workspaces';
import { Back, Chev, Close, Link, People, Person, Plus } from './icons';
import { openDialog, toast } from './overlay';

/** What's shown. `list` is the phone's first screen; beside the list, on a computer, it's the account. */
type At =
  | { name: 'list' } | { name: 'account' } | { name: 'password' } | { name: 'agents' } | { name: 'new' }
  | { name: 'workspace'; id: string }
  | { name: 'person'; workspace: string; user: string; email: string }
  | { name: 'role'; of: At; person: Account }
  | { name: 'sure'; of: At; title: string; body: string; ok: string; run: () => Promise<At | null> };

// Kept outside the window, which is drawn afresh when another workspace is shown.
let at: At = { name: 'list' };
export function openSettings(to: At = { name: 'list' }) {
  at = to;
  openDialog((close) => <Settings close={close} />, { cls: 'settings', label: 'Settings' });
}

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
/** The same for an account, where the server's own words are meant for the person. */
const said = (e: unknown) => why(e, (e as Error)?.message || 'That didn’t work.');

/** Changes something on the server, then reads the workspaces again. Says so if it didn't work. */
export async function change(spaces: Spaces, run: () => Promise<unknown>, failed: string): Promise<boolean> {
  try {
    await run();
  } catch (e) {
    toast(why(e, failed));
    return false;
  }
  await spaces.refresh();
  return true;
}

const me = () => pb.authStore.record!;

/** The one it's inside, or null for one that's in the list. */
function above(a: At): At | null {
  switch (a.name) {
    case 'password': return { name: 'account' };
    case 'person': return { name: 'workspace', id: a.workspace };
    case 'role': case 'sure': return a.of;
    default: return null;
  }
}
function titleOf(a: At, spaces: Spaces): string {
  switch (a.name) {
    case 'list': case 'account': return 'Account';
    case 'password': return 'Change password';
    case 'agents': return 'Connected agents';
    case 'new': return 'New workspace';
    case 'workspace': return spaces.joined.find((w) => w.id === a.id)?.name ?? 'Workspace';
    case 'person': return a.email;
    case 'role': return 'Managing accounts';
    case 'sure': return a.title;
  }
}

function Settings({ close }: { close: () => void }) {
  const spaces = useSpaces();
  const [, redraw] = useState(0);
  const [agents, setAgents] = useState<Agents | null>(null);
  const [agentsErr, setAgentsErr] = useState('');
  const pane = useRef<HTMLElement>(null);
  const go = (to: At) => { at = to; redraw((n) => n + 1); };
  useEffect(() => { readAgents().then(setAgents, (e) => setAgentsErr(said(e))); }, []);
  // What was pressed may be gone. A field that takes the focus itself keeps it.
  useEffect(() => { if (!pane.current?.contains(document.activeElement)) pane.current?.focus({ preventScroll: true }); }, [at]);

  const now = at;
  const up = above(now);
  let root = now;
  for (let a = above(root); a; a = above(a)) root = a;
  const nav = (to: At, label: string, icon: JSX.Element, value?: number) => {
    const on = root.name === to.name && (root.name !== 'workspace' || root.id === (to as { id: string }).id);
    return (
      <button type="button" class={`set-nav-it${on || (root.name === 'list' && to.name === 'account') ? ' on' : ''}`} aria-current={on ? 'page' : undefined} onClick={() => go(to)}>
        {icon}<span class="ell">{label}</span>{value !== undefined && <span class="set-val">{value}</span>}<span class="set-chev"><Chev /></span>
      </button>
    );
  };
  const workspace = now.name === 'workspace' ? spaces.joined.find((w) => w.id === now.id) : undefined;
  return (
    <div class={`set${now.name === 'list' ? ' at-list' : ''}`}>
      <nav class="set-nav" aria-label="Settings">
        <div class="set-head"><span class="set-side" /><h2 class="modal-title">Settings</h2><button type="button" class="icon-btn set-side" aria-label="Close" onClick={close}><Close /></button></div>
        <div class="set-cap">You</div>
        <div class="set-group">
          {nav({ name: 'account' }, 'Account', <Person />)}
          {nav({ name: 'agents' }, 'Connected agents', <Link />, agents?.agents.length)}
        </div>
        <div class="set-cap">Workspaces</div>
        <div class="set-group">
          {spaces.joined.map((w) => nav({ name: 'workspace', id: w.id }, w.name, <People />))}
          {nav({ name: 'new' }, 'New workspace', <Plus />)}
        </div>
      </nav>
      <section class="set-pane" ref={pane} tabIndex={-1} aria-label={titleOf(now, spaces)}>
        <div class="set-head">
          <button type="button" class={`icon-btn set-side set-back${up ? '' : ' only-phone'}`} aria-label="Back" onClick={() => go(up ?? { name: 'list' })}><Back size={18} /></button>
          <h2 class="modal-title">{titleOf(now, spaces)}</h2>
          <button type="button" class="icon-btn set-side" aria-label="Close" onClick={close}><Close /></button>
        </div>
        <div class="set-body" key={JSON.stringify(now)}>
          {(now.name === 'list' || now.name === 'account') && <AccountPane go={go} />}
          {now.name === 'password' && <PasswordPane spaces={spaces} done={() => { go({ name: 'account' }); readAgents().then(setAgents, () => {}); }} />}
          {now.name === 'agents' && <AgentsPane agents={agents} err={agentsErr} set={setAgents} />}
          {now.name === 'new' && <NewPane spaces={spaces} go={go} />}
          {now.name === 'workspace' && (workspace ? <WorkspacePane spaces={spaces} w={workspace} go={go} /> : <p class="modal-body">You’re not in this workspace any more.</p>)}
          {now.name === 'person' && <PersonPane spaces={spaces} at={now} go={go} />}
          {now.name === 'role' && <RolePane at={now} go={go} />}
          {now.name === 'sure' && <SurePane at={now} go={go} />}
        </div>
      </section>
    </div>
  );
}

// ---------- parts ----------

/** Rows in a box. With `run`, the whole row is a button. */
function Row({ left, title, sub, value, run, children }: { left?: string; title: ComponentChildren; sub?: ComponentChildren; value?: string; run?: () => void; children?: ComponentChildren }) {
  const inside = (
    <>
      {left && <span class="avatar" aria-hidden="true">{left.slice(0, 1).toUpperCase()}</span>}
      <span class="set-text">{title}{sub && <span class="set-sub">{sub}</span>}</span>
      {value && <span class="set-val">{value}</span>}
      {children}
    </>
  );
  return <li>{run ? <button type="button" class="set-row" onClick={run}>{inside}<span class="set-val"><Chev /></span></button> : <div class="set-row">{inside}</div>}</li>;
}

/** Something to copy, and what it's for. */
function CopyLine({ label, text, hint }: { label: string; text: string; hint: string }) {
  const box = useRef<HTMLInputElement>(null);
  const copy = async () => {
    box.current?.select();
    try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy the selected text'); }
  };
  return (
    <>
      <div class="people-add">
        <input ref={box} class="field" readonly aria-label={label} value={text} onFocus={(e) => e.currentTarget.select()} />
        <button type="button" class="btn" onClick={() => void copy()}>Copy</button>
      </div>
      <p class="people-hint">{hint}</p>
    </>
  );
}

function Err({ text, id }: { text: string; id?: string }) { return text ? <p class="people-err" role="alert" id={id}>{text}</p> : null; }

function SurePane({ at: a, go }: { at: Extract<At, { name: 'sure' }>; go: (to: At) => void }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    const next = await a.run();
    setBusy(false);
    if (at === a) go(next ?? a.of); // unless they've gone elsewhere meanwhile
  };
  return (
    <>
      <p class="modal-body">{a.body}</p>
      <div class="set-btns">
        <button type="button" class="btn danger" disabled={busy} onClick={() => void run()}>{a.ok}</button>
        <button type="button" class="btn" onClick={() => go(a.of)}>Cancel</button>
      </div>
    </>
  );
}

// ---------- you ----------

function AccountPane({ go }: { go: (to: At) => void }) {
  const { name, email } = me();
  const [busy, setBusy] = useState(false);
  const out = async () => {
    setBusy(true);
    try { await signOut(); } catch { toast('Couldn’t sign out. Try again once you’re connected.'); setBusy(false); }
  };
  if (DEMO) return <><Who name={name} email="" /><p class="people-hint">The demo has no account: your notes are kept in this browser only.</p></>;
  return (
    <>
      <Who name={name} email={email} sub={managesAccounts() ? 'Owner of this Quill' : ''} />
      <ul class="set-box"><Row title="Change password" run={() => go({ name: 'password' })} /></ul>
      <div class="set-btns"><button type="button" class="btn danger" disabled={busy} onClick={() => void out()}>Sign out</button></div>
    </>
  );
}

function Who({ name, email, sub }: { name: string; email: string; sub?: string }) {
  return (
    <div class="set-who">
      <span class="avatar" aria-hidden="true">{(name || email).slice(0, 1).toUpperCase()}</span>
      <div><b>{name || email}</b><p>{[name && email, sub].filter(Boolean).join(' · ')}</p></div>
    </div>
  );
}

function PasswordPane({ spaces, done }: { spaces: Spaces; done: () => void }) {
  const [was, setWas] = useState('');
  const [chosen, setChosen] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState({ text: '', field: '' });
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const send = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr({ text: '', field: '' });
    try {
      await changePassword(was, chosen);
      void spaces.signedInAgain();
      toast('Password changed. You’re signed out everywhere else.');
      done();
    } catch (x) {
      const field = (x as { field?: string }).field ?? '';
      setErr({ text: said(x), field });
      setBusy(false);
      if (field) form.current?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
    }
  };
  const field = (name: string, label: string, value: string, set: (v: string) => void, more: { autocomplete: 'current-password' | 'new-password'; minLength?: number }) => (
    <label class="set-label">{label}
      <input class="field" name={name} type={(show ? 'text' : 'password') as 'password'} required maxLength={70} value={value} onInput={(e) => set(e.currentTarget.value)}
        aria-invalid={err.field === name || undefined} aria-describedby={err.field === name ? 'set-problem' : undefined} {...more} />
    </label>
  );
  return (
    <form ref={form} class="set-form" onSubmit={(e) => void send(e)}>
      <input class="set-user" type="email" name="email" autocomplete="username" value={me().email} readonly tabIndex={-1} aria-hidden="true" />
      {field('password', 'Current password', was, setWas, { autocomplete: 'current-password' })}
      {field('new-password', 'New password', chosen, setChosen, { autocomplete: 'new-password', minLength: 12 })}
      <label class="set-check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.currentTarget.checked)} /> Show passwords</label>
      <p class="people-hint">At least 12 characters. This signs you out everywhere else and disconnects your agents.</p>
      <Err text={err.text} id="set-problem" />
      <div class="set-btns"><button type="submit" class="btn pri" disabled={busy}>Change password</button></div>
    </form>
  );
}

function lastUsed(used: number) {
  if (!used) return 'Not used yet';
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(used)) / 86400_000);
  return `Last used ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : new Date(used).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

function AgentsPane({ agents, err, set }: { agents: Agents | null; err: string; set: (a: Agents) => void }) {
  if (!agents) return err ? <Err text={err} /> : null;
  const disconnect = (id: string) => disconnectAgent(id).then(set, (e) => toast(said(e)));
  return (
    <>
      <ul class="set-box">
        {agents.agents.map((a) => (
          <Row key={a.id} title={a.name} sub={`${a.where} · ${lastUsed(a.used)}`}>
            <button type="button" class="btn sm danger" aria-label={`Disconnect ${a.name}`} onClick={() => void disconnect(a.id)}>Disconnect</button>
          </Row>
        ))}
        {!agents.agents.length && <Row title="No agents are connected" />}
      </ul>
      {agents.address ? (
        <>
          <h3>{agents.agents.length ? 'Connect another' : 'Connect an agent'}</h3>
          <CopyLine label="Address for agents" text={agents.address} hint="Add a connector with this address in Claude, or another app that supports MCP." />
        </>
      ) : <p class="people-hint">Agents can’t be connected to the demo.</p>}
    </>
  );
}

// ---------- workspaces ----------

function NewPane({ spaces, go }: { spaces: Spaces; go: (to: At) => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const make = async (e: Event) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    let made: Workspace | undefined;
    const verified = await pb.collection('users').getOne(me().id, { requestKey: null }).then((r) => r.verified, () => true);
    const failed = verified ? 'Couldn’t make the workspace.' : 'You can’t make workspaces yet. Ask whoever runs this Quill for a password link, which confirms your address.';
    if (await change(spaces, async () => { made = await createWorkspace(pb, name); }, failed)) {
      go({ name: 'workspace', id: made!.id });
      goTo(spaces, made!.id);
    } else setBusy(false);
  };
  return (
    <form class="set-form" onSubmit={(e) => void make(e)}>
      <label class="set-label">Name<input ref={input} class="field" maxLength={100} value={name} onInput={(e) => setName(e.currentTarget.value)} /></label>
      <p class="people-hint">{DEMO ? 'Nobody can be invited in the demo.' : 'Only you are in it until you invite people.'}</p>
      <div class="set-btns"><button type="submit" class="btn pri" disabled={busy || !name.trim()}>Create workspace</button></div>
    </form>
  );
}

function WorkspacePane({ spaces, w, go }: { spaces: Spaces; w: Workspace; go: (to: At) => void }) {
  const here: At = { name: 'workspace', id: w.id };
  const [people, setPeople] = useState<Member[] | null>(null);
  const [err, setErr] = useState('');
  const [name, setName] = useState(w.name);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState({ email: '', url: '' });
  useEffect(() => setName(w.name), [w.name]);
  // Read again each time the list of workspaces is, which is on every change to who is in them.
  useEffect(() => {
    let old = false;
    readMembers(pb, w.id).then((m) => { if (!old) { setPeople(m); setErr(''); } }, (e) => { if (!old) setErr(why(e, 'Couldn’t read who is in it.')); });
    return () => { old = true; };
  }, [w.id, spaces.reads]);

  const rename = (e: Event) => {
    e.preventDefault();
    if (name.trim() && name.trim() !== w.name) void change(spaces, () => renameWorkspace(pb, w.id, name), 'Couldn’t rename it.').then((ok) => { if (ok) toast('Renamed'); });
  };
  const getLink = async (p: Member) => {
    try { setLink({ email: p.email, url: await invitationLink(pb, p.id) }); } catch (e) { toast(why(e, 'Couldn’t make a link.')); }
  };
  const add = async (e: Event) => {
    e.preventDefault();
    const to = email.trim().toLowerCase();
    if (!to || busy) return;
    if (to === w.ownerEmail.toLowerCase() || people?.some((p) => p.email === to)) { toast(`${to} is already here`); return; }
    setBusy(true);
    if (await change(spaces, () => invite(pb, w.id, to), `Couldn’t invite ${to}.`)) { setEmail(''); toast(`Invited ${to}`); }
    setBusy(false);
  };
  const remove = (p: Member) => {
    if (p.joined) go(takeOut(spaces, w, p, here));
    else void change(spaces, () => removeMember(pb, p.id), `Couldn’t take ${p.email} out.`);
  };
  /** An owner of this Quill opens someone; anyone else has nothing to see there. */
  const open = (user: string | undefined, of: string) => (user && managesAccounts() ? () => go({ name: 'person', workspace: w.id, user, email: of }) : undefined);
  const mine = people?.find((p) => p.user === me().id);
  const leave = () => go({
    name: 'sure', of: here, title: `Leave ${w.name}?`, body: 'You won’t see its notes unless you’re invited again. What you wrote stays there.', ok: 'Leave',
    run: async () => ((await change(spaces, () => removeMember(pb, mine!.id), 'Couldn’t leave it.')) ? { name: 'list' } : null),
  });
  const drop = () => go({
    name: 'sure', of: here, title: `Delete ${w.name}?`, body: 'Every note and file in it will be deleted, for everyone. This can’t be undone.', ok: 'Delete workspace',
    run: async () => ((await change(spaces, () => deleteWorkspace(pb, w.id), 'Couldn’t delete it.')) ? { name: 'list' } : null),
  });
  return (
    <>
      {w.mine && (
        <>
          <h3>Name</h3>
          <form class="people-add" onSubmit={rename}>
            <input class="field" maxLength={100} aria-label="Workspace name" value={name} onInput={(e) => setName(e.currentTarget.value)} />
            <button type="submit" class="btn" disabled={!name.trim() || name.trim() === w.name}>Rename</button>
          </form>
        </>
      )}
      <h3>People</h3>
      {w.mine && !DEMO && (
        <form class="people-add" onSubmit={(e) => void add(e)}>
          <input class="field" type="email" required placeholder="Invite by email address" aria-label="Email address to invite" value={email} onInput={(e) => setEmail(e.currentTarget.value)} />
          <button type="submit" class="btn pri" disabled={busy || !email.trim()}>Invite</button>
        </form>
      )}
      <ul class="set-box people-list">
        <Row left={w.ownerEmail} title={w.ownerEmail} value="Owner" run={open(w.owner, w.ownerEmail)} />
        {people?.map((p) => {
          const run = p.joined ? open(p.user, p.email) : undefined;
          return (
            <Row key={p.id} left={p.email} title={p.email} value={p.joined ? 'Joined' : 'Invited'} run={run}>
              {w.mine && !p.joined && <button type="button" class="icon-btn" aria-label={`Get a link for ${p.email}`} title="Get a link to send them" onClick={() => void getLink(p)}><Link size={14} /></button>}
              {w.mine && !run && <button type="button" class="icon-btn" aria-label={`Remove ${p.email}`} title="Remove" onClick={() => remove(p)}><Close size={14} /></button>}
            </Row>
          );
        })}
      </ul>
      {link.url && people?.some((p) => p.email === link.email && !p.joined) && (
        <CopyLine label={`Invitation link for ${link.email}`} text={link.url} hint={`Send this to ${link.email}. It works once, for a week, and replaces any earlier link.`} />
      )}
      <Err text={err} />
      <p class="people-hint">
        Everyone here can see and edit every note in {w.name}. Your private notes stay yours.
        {DEMO ? ' Nobody can be invited in the demo.' : w.mine && ' Quill doesn’t send an email: they see the invitation when they sign in with that address. For someone new here, get a link to pass on.'}
      </p>
      <div class="set-btns">
        {w.mine && <button type="button" class="btn danger" onClick={drop}>Delete workspace…</button>}
        {!w.mine && mine && <button type="button" class="btn danger" onClick={leave}>Leave workspace…</button>}
      </div>
    </>
  );
}

const takeOut = (spaces: Spaces, w: Workspace, p: Member, of: At): At => ({
  name: 'sure', of, title: `Take ${p.email} out?`, body: `They won’t see anything in ${w.name} from now on. What they wrote stays.`, ok: 'Take out',
  run: async () => ((await change(spaces, () => removeMember(pb, p.id), `Couldn’t take ${p.email} out.`)) ? { name: 'workspace', id: w.id } : null),
});

// ---------- someone's account, for an owner of this Quill ----------

function PersonPane({ spaces, at: a, go }: { spaces: Spaces; at: Extract<At, { name: 'person' }>; go: (to: At) => void }) {
  const w = spaces.joined.find((x) => x.id === a.workspace);
  const [p, setP] = useState<Account | null>(null);
  const [member, setMember] = useState<Member | undefined>();
  const [err, setErr] = useState('');
  const [link, setLink] = useState<{ url: string; until: string } | null>(null);
  useEffect(() => {
    let old = false;
    const failed = (e: unknown) => { if (!old) setErr(said(e)); };
    readPerson(a.user).then((x) => { if (!old) setP(x); }, failed);
    readMembers(pb, a.workspace).then((m) => { if (!old) setMember(m.find((x) => x.user === a.user)); }, failed);
    return () => { old = true; };
  }, [a.user, a.workspace, spaces.reads]);
  if (!p) return err ? <Err text={err} /> : null;
  const name = p.name || p.email;
  const makeLink = () => passwordLink(p.id).then(setLink, (e) => toast(said(e)));
  const erase = () => go({
    name: 'sure', of: a, title: `Delete ${name}’s account?`, ok: 'Delete account',
    body: 'They will be signed out and can’t sign in again. Their private notes and files are deleted too. Notes in workspaces stay.',
    run: async () => {
      try { await deleteAccount(p.id); } catch (e) { toast(said(e)); return null; }
      await spaces.refresh();
      return { name: 'workspace', id: a.workspace };
    },
  });
  const manages = p.role === 'owner';
  return (
    <>
      <Who name={p.name} email={p.email} sub={p.lacks} />
      {w?.mine && member && (
        <>
          <h3>In {w.name}</h3>
          <div class="set-btns"><button type="button" class="btn" onClick={() => go(takeOut(spaces, w, member, a))}>Take out of workspace…</button></div>
        </>
      )}
      <h3>{p.id === me().id ? 'Your' : 'Their'} Quill account</h3>
      <p class="people-hint">Only owners of this Quill see this.</p>
      <ul class="set-box">
        <Row title="Can manage accounts" value={manages ? 'Yes' : 'No'} run={p.mayChange ? () => go({ name: 'role', of: a, person: p }) : undefined} />
        <Row title="Make a new password link" sub="For when they can’t sign in" run={() => void makeLink()} />
      </ul>
      {link && <CopyLine label={`Password link for ${p.email}`} text={link.url} hint={`Send this to ${p.email}. It works once, until ${new Date(`${link.until.replace(' ', 'T')}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, and replaces any earlier link.`} />}
      {p.mayRemove && <div class="set-btns"><button type="button" class="btn danger" onClick={erase}>Delete account…</button></div>}
    </>
  );
}

function RolePane({ at: a, go }: { at: Extract<At, { name: 'role' }>; go: (to: At) => void }) {
  const p = a.person;
  const set = async (manages: boolean): Promise<At | null> => {
    try { await setManages(p.id, manages); } catch (e) { toast(said(e)); return null; }
    return p.id === me().id && a.of.name === 'person' ? { name: 'workspace', id: a.of.workspace } : a.of;
  };
  const pick = (manages: boolean) => {
    if (manages === (p.role === 'owner')) { go(a.of); return; }
    // Giving it up can't be undone by the same person.
    if (p.id === me().id) go({ name: 'sure', of: a.of, title: 'Stop managing accounts?', body: 'You could no longer look after other people’s accounts. Only another owner can change it back.', ok: 'Stop managing accounts', run: () => set(false) });
    else void set(manages).then((next) => { if (next) go(next); });
  };
  const option = (manages: boolean, title: string, sub: string) => (
    <li><button type="button" class="set-row" aria-pressed={(p.role === 'owner') === manages} onClick={() => pick(manages)}>
      <span class="set-text">{title}<span class="set-sub">{sub}</span></span>{(p.role === 'owner') === manages && <span class="menu-check" aria-hidden="true">✓</span>}
    </button></li>
  );
  return <ul class="set-box">{option(true, 'Owner', 'Can manage everyone’s accounts')}{option(false, 'Member', 'Can use Quill and make workspaces')}</ul>;
}

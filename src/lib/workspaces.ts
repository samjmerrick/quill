// Workspaces: sets of notes more than one person can see and edit. The only code that talks to quill_workspaces and
// quill_members (pocketbase/migrations/6_quill_workspaces.js, whose rules decide who may do what).
//
// A person has their private notes, and the workspaces they made or have joined. Each has a page tree, notes and files
// of its own, opened with its own Sync and Files; nothing in one is seen from another. Someone is invited by email
// address, and sees what's in the workspace once they've accepted. Whoever invited them can pass on a link, which is how someone
// without an account gets one (pocketbase/hooks/lib/invitations.js).
import type PocketBase from 'pocketbase';

/** Where notes and files are kept: a person's private ones, or a workspace's. */
export interface Home { owner: string; workspace?: string }

/** The fields saying which home a record belongs to: a person or a workspace, never both. */
export const homeFields = (h: Home) => (h.workspace ? { owner: '', workspace: h.workspace } : { owner: h.owner, workspace: '' });
/** The filter for a home's records. The rules let a person read their private records and all their workspaces', so
 *  every request says which it means. (Ids are PocketBase's: letters and digits.) */
export const homeFilter = (h: Home) => `workspace = "${(h.workspace ?? '').replace(/\W/g, '')}"`;
export const inHome = (h: Home, r: Record<string, unknown>) => (r.workspace ?? '') === (h.workspace ?? '');

export interface Workspace {
  id: string; name: string;
  /** Whose it is: they invite people, rename it and delete it. */
  ownerEmail: string;
  /** Their id, or '' once their account is gone. Not there in a list kept by an earlier build. */
  owner?: string;
  mine: boolean;
}
/** Someone in a workspace, or invited to it and not yet `joined`. */
export interface Member { id: string; email: string; user: string; joined: boolean }
/** An invitation to this person. */
export interface Invitation { id: string; workspace: Workspace }

const opts = { requestKey: null };
const me = (pb: PocketBase) => pb.authStore.record!;
const workspaces = (pb: PocketBase) => pb.collection('quill_workspaces');
const people = (pb: PocketBase) => pb.collection('quill_members');

/** The workspaces the signed-in person is in, by name, and those they're invited to. */
export async function readWorkspaces(pb: PocketBase): Promise<{ joined: Workspace[]; invitations: Invitation[] }> {
  const [all, rows] = await Promise.all([
    workspaces(pb).getFullList(opts),
    people(pb).getFullList({ filter: pb.filter('user = {:id} || user = ""', { id: me(pb).id }), ...opts }),
  ]);
  const list = all.map((r): Workspace => ({ id: r.id, name: r.name, ownerEmail: r.owner_email, owner: r.owner, mine: r.owner === me(pb).id }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.id.localeCompare(b.id));
  const joined = list.filter((w) => w.mine || rows.some((r) => r.workspace === w.id && r.user === me(pb).id));
  const invitations = list.filter((w) => !joined.includes(w)).flatMap((workspace) => {
    const row = rows.find((r) => r.workspace === workspace.id && !r.user && r.email === me(pb).email?.toLowerCase());
    return row ? [{ id: row.id, workspace }] : [];
  });
  return { joined, invitations };
}

export async function createWorkspace(pb: PocketBase, name: string): Promise<Workspace> {
  const r = await workspaces(pb).create({ name: name.trim(), owner: me(pb).id, owner_email: me(pb).email }, opts);
  return { id: r.id, name: r.name, ownerEmail: r.owner_email, owner: r.owner, mine: true };
}
export const renameWorkspace = async (pb: PocketBase, id: string, name: string) => { await workspaces(pb).update(id, { name: name.trim() }, opts); };
/** Deletes a workspace, with every note and file in it, for everyone. */
export const deleteWorkspace = async (pb: PocketBase, id: string) => { await workspaces(pb).delete(id, opts); };

/** Everyone in a workspace besides its owner, and those invited. */
export async function readMembers(pb: PocketBase, workspace: string): Promise<Member[]> {
  const rows = await people(pb).getFullList({ filter: pb.filter('workspace = {:workspace}', { workspace }), sort: 'email', ...opts });
  return rows.map((r) => ({ id: r.id, email: r.email, user: r.user, joined: !!r.user }));
}
export const invite = async (pb: PocketBase, workspace: string, email: string) => { await people(pb).create({ workspace, email: email.trim().toLowerCase(), user: '' }, opts); };
/** A new link to pass on to someone invited, in place of any earlier one. With it, someone new can make their account. */
export const invitationLink = async (pb: PocketBase, invitation: string): Promise<string> =>
  (await pb.send(`/api/quill/invitations/${encodeURIComponent(invitation)}/link`, { method: 'POST', ...opts })).url;
export const accept = async (pb: PocketBase, invitation: string) => { await people(pb).update(invitation, { user: me(pb).id }, opts); };
/** Takes someone out of a workspace, takes back an invitation, or (their own) leaves or declines. */
export const removeMember = async (pb: PocketBase, member: string) => { await people(pb).delete(member, opts); };

/** After a new password, which ends what the live connection may hear: asking for anything more signs it in again. */
export async function listenAgain(pb: PocketBase) {
  await (await workspaces(pb).subscribe('*', () => {}, { query: { again: Date.now() } }))();
}

/** Tells of a change to any workspace, or to who is in it. Returns a function that stops. */
export async function watchWorkspaces(pb: PocketBase, changed: () => void): Promise<() => void> {
  const stops = await Promise.all([workspaces(pb).subscribe('*', changed), people(pb).subscribe('*', changed)]);
  return () => { for (const s of stops) void s().catch(() => {}); };
}

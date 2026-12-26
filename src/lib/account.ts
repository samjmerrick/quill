// The signed-in person's account, and for an owner of this Quill everyone's: the only code that asks session/ about them.
// Unlike notes, none of it is kept on the device, so it needs a connection.
import { account, signOut } from '../../session/browser.js';
import { pb, signInEnded } from './pb';

export { signOut };

/** Someone's account, as an owner sees it. */
export interface Person { id: string; email: string; name: string; role: string; lacks: string; mayChange: boolean; mayRemove: boolean }
/** An agent that may act for this person. `where` is the site it's on, `used` when it last called (0: not yet). */
export interface Agent { id: string; name: string; where: string; used: number }
export interface Agents { agents: Agent[]; /** What to give another one, or '' in the demo. */ address: string }

async function ask<T>(path: string, form?: Record<string, string>): Promise<T> {
  try {
    return await account<T>(path, { form, person: pb.authStore.record?.id });
  } catch (e) {
    if ((e as { status?: number }).status === 401) signInEnded();
    throw e;
  }
}

/** Whether this person manages the accounts here. The server decides again at each request. */
export const managesAccounts = () => pb.authStore.record?.role === 'owner';
export const changePassword = (password: string, chosen: string) => ask('/account/password', { password, 'new-password': chosen });

export const readAgents = () => ask<Agents>('/agents');
export const disconnectAgent = (id: string) => ask<Agents>('/agents', { id });

export const readPerson = (id: string) => ask<Person>(`/people/${id}`);
/** A link with which they choose a new password, in place of any earlier one. `until` is in UTC. */
export const passwordLink = (id: string) => ask<{ url: string; until: string }>(`/people/${id}/link`, {});
export async function setManages(id: string, manages: boolean) {
  await ask(`/people/${id}/role`, { role: manages ? 'owner' : 'member', sure: 'yes' }); // asked in the window
  const me = pb.authStore.record;
  if (me?.id === id) pb.authStore.save('', { ...me, role: manages ? 'owner' : 'member' });
}
export const deleteAccount = (id: string) => ask(`/people/${id}/remove`, {});

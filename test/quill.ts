// People and their sign-ins on the Quill the tests run against (scripts/with-quill.mjs), as a browser would have them.
import PocketBase, { BaseAuthStore } from 'pocketbase';

export const QUILL = process.env.QUILL_URL!;
export const PASSWORD = 'an invented password';
if (!QUILL) throw new Error('run with scripts/with-quill.mjs (npm run test:sync)');

let admin: Promise<PocketBase> | null = null;
/** PocketBase as its admin, past every rule. One sign-in for them all: those are limited. */
export const asAdmin = () => (admin ??= (async () => {
  const pb = new PocketBase(QUILL, new BaseAuthStore());
  pb.autoCancellation(false);
  await pb.collection('_superusers').authWithPassword(process.env.PB_ADMIN!, process.env.PB_PASSWORD!);
  return pb;
})());

let n = 0;
/** Someone with an account. Returns their address. */
export async function person(name = 'p') {
  const email = `${name}${process.pid}-${Date.now()}-${n++}@example.com`;
  await (await asAdmin()).collection('users').create({ email, password: PASSWORD, passwordConfirm: PASSWORD, verified: true });
  return email;
}

export const post = (path: string, form: Record<string, string>, headers: Record<string, string> = {}) =>
  fetch(`${QUILL}${path}`, { method: 'POST', redirect: 'manual', headers: { Origin: QUILL, ...headers }, body: new URLSearchParams(form) });
/** An account screen's data, as the Settings window asks for it (src/lib/account.ts). With `form`, a change. */
export const account = (path: string, cookie: string, form?: Record<string, string>, headers: Record<string, string> = {}) =>
  fetch(`${QUILL}/auth${path}`, {
    method: form ? 'POST' : 'GET', redirect: 'manual', headers: { Accept: 'application/json', Cookie: cookie, ...(form ? { Origin: QUILL } : {}), ...headers }, ...(form ? { body: new URLSearchParams(form) } : {}),
  });
/** The sign-in a response set, as `name=value`, or ''. */
export const cookieIn = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('quill_session=') && !c.endsWith('=')) ?? '';

const cookies = new WeakMap<PocketBase, { cookie: string }>();
/** The cookie a client sends. Set it to '' for a sign-in that has run out, as a browser drops it then. */
export const jar = (pb: PocketBase) => cookies.get(pb)!;
/** The token in it, as an agent's calls have one. */
export const tokenOf = (pb: PocketBase) => jar(pb).cookie.split('=')[1];

export async function cookieFor(email: string) {
  const res = await post('/auth/sign-in', { email, password: PASSWORD });
  const cookie = cookieIn(res);
  if (!cookie) throw new Error(`${email} couldn’t sign in: ${res.status}`);
  return cookie;
}
/** A client as the app has it (src/lib/pb.ts): the sign-in is only in the cookie. */
export async function signedIn(email: string) {
  const pb = new PocketBase(QUILL, new BaseAuthStore());
  pb.autoCancellation(false);
  const own = { cookie: await cookieFor(email) };
  cookies.set(pb, own);
  const me = await (await fetch(`${QUILL}/auth/me`, { headers: { Cookie: own.cookie } })).json() as { id: string };
  pb.authStore.save('', { id: me.id, email, collectionId: '', collectionName: 'users' });
  pb.beforeSend = (url, options) => ({ url, options: { ...options, headers: { ...options.headers, 'X-Quill-Person': me.id, Origin: QUILL, ...(own.cookie ? { Cookie: own.cookie } : {}) } } });
  return pb;
}

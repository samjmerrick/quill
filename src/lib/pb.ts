import PocketBase, { BaseAuthStore } from 'pocketbase';
import { goToSignIn, who, type Account } from '../../session/browser.js';

export { goToSignIn, who, type Account };

// PocketBase answers at the app's own address (/api), through Quill's server. The sign-in is a cookie this page can't
// read (session/), which the browser sends by itself, so the client holds no token: only who it's for.
export const pb = new PocketBase(location.origin, new BaseAuthStore());
pb.autoCancellation(false);

/** The person whose notes these are, from here until the page is left. */
export function signedInAs(a: Account) {
  pb.authStore.save('', { id: a.id, email: a.email, name: a.name, role: a.role, label: a.label, collectionId: '', collectionName: 'users' });
}

// The cookie belongs to the whole browser, so another tab can sign out, or sign in as someone else, while this one has
// notes open. Every request says whose they are, and is refused (401) if that isn't who is signed in now, so one
// person's notes never end up among another's (pocketbase/hooks/quill.pb.js).
pb.beforeSend = (url, options) => {
  const id = pb.authStore.record?.id;
  return { url, options: id ? { ...options, headers: { ...options.headers, 'X-Quill-Person': id } } : options };
};
let refused = () => {};
/** Calls `fn` when the server no longer takes this person's sign-in. */
export const onRefused = (fn: () => void) => { refused = fn; };
/** An answer that didn't come through `pb` said so (account.ts). */
export const signInEnded = () => refused();
pb.afterSend = (response, data) => { if (response.status === 401) refused(); return data; };

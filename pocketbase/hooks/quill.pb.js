/// <reference path="../pb_data/types.d.ts" />
// What Quill adds to PocketBase: signing in (session/), agents and invitations. Who may read and write notes is decided
// by the collection rules (../migrations), not here.
// Each handler runs on its own, so it loads what it needs itself.
require(`${__hooks}/session/hook.js`);

// PocketBase answers someone whose token has run out as a guest, with empty lists. To a device that would look like
// having caught up, and like a deletion being done. An error makes it keep what it has and wait.
// The same when a page says whose notes it has open (src/lib/pb.ts) and someone else has signed in since.
routerUse((e) => {
  if (!/^\/api\/(collections\/quill_|quill\/)/.test(e.request.url.path)) return e.next();
  const whose = e.request.header.get('X-Quill-Person');
  if (!e.auth || (whose && whose !== e.auth.id)) throw new UnauthorizedError('Sign in first.');
  return e.next();
});
onRealtimeSubscribeRequest((e) => {
  const whose = e.requestInfo().headers.x_quill_person;
  if (e.subscriptions.length && (!e.auth || (whose && whose !== e.auth.id))) throw new UnauthorizedError('Sign in first.');
  e.next();
});

// ---------- invitations (lib/invitations.js) ----------

routerAdd('POST', '/api/quill/invitations/{id}/link', (e) => {
  const { makeLink } = require(`${__hooks}/lib/invitations.js`);
  const link = makeLink(e.app, e.auth, e.request.pathValue('id'));
  if (!link) throw new NotFoundError();
  return e.json(200, link);
}, $apis.requireAuth('users'));
routerAdd('GET', '/auth/join', (e) => require(`${__hooks}/lib/invitations.js`).page(e));
routerAdd('POST', '/auth/join', (e) => require(`${__hooks}/lib/invitations.js`).join(e), $apis.bodyLimit(10000));

// ---------- connected agents (lib/agents.js) ----------

routerAdd('GET', '/auth/agents', (e) => require(`${__hooks}/lib/agents.js`).screen(e));
routerAdd('POST', '/auth/agents', (e) => require(`${__hooks}/lib/agents.js`).screen(e), $apis.bodyLimit(10000));

// ---------- for Quill's own server only (server/) ----------
// It never passes these addresses on, and shows the key it made at its start.

routerAdd('POST', '/internal/{name}', (e) => {
  const key = $os.getenv('QUILL_INTERNAL_KEY');
  if (!key || !$security.equal(e.request.header.get('X-Quill-Internal'), key)) throw new NotFoundError();
  const name = e.request.pathValue('name');
  let answer;
  try { answer = require(`${__hooks}/lib/internal.js`).answer(e, name, e.requestInfo().body); } catch (err) {
    if (!err.value) console.error(`${name}: ${err}`); // PocketBase would answer 400 and say nothing
    throw err;
  }
  return e.json(200, answer);
});

// Bringing a new person in. Sign-up is closed: the one exception is someone invited to a workspace, by a link that whoever
// invited them passes on. It works once, for a week, only for the address invited and only while the invitation waits.
//
// The link shows that someone was given it by the workspace's owner, not that the address is theirs: that owner could have opened it
// themselves. So it only lets them into this one workspace, and never changes an account that exists. An account made
// with it isn't `verified`, and so isn't shown other invitations to that address, unless the server's owner invited
// them, or later sends them a password link.
const { atomic, orNull, Problem } = require('../session/lib/util.js');
const { settings } = require('../session/lib/settings.js');
const { attempt } = require('../session/lib/limits.js');
const { identify, sameOrigin, signIn } = require('../session/lib/request.js');
const { pages } = require('../session/lib/pages.js');
const people = require('../session/lib/people.js');

const WEEK = 7 * 86400000;
const OLD = 'This link has been used, replaced or has expired. Ask whoever invited you for a new one.';
const hash = (token) => $security.sha256(String(token || ''));

/** An invitation still waiting for an answer, with its workspace. */
function waiting(app, id) {
  const member = orNull(() => app.findRecordById('quill_members', id));
  if (!member || member.getString('user')) return null;
  return { member, email: member.getString('email'), workspace: app.findRecordById('quill_workspaces', member.getString('workspace')) };
}

/** A new link for an invitation, in place of any earlier one. Null unless `user` owns the workspace. It's made the same way whether or not
 *  the address has an account. */
function makeLink(app, user, id) {
  const i = waiting(app, id);
  if (!i || i.workspace.getString('owner') !== user.id || settings().demo) return null;
  const token = $security.randomString(43);
  atomic(app, (tx) => {
    for (const old of tx.findRecordsByFilter('quill_invite_links', 'member = {:m} || until <= {:now}', '', 0, 0, { m: id, now: Date.now() })) tx.delete(old);
    tx.save(new Record(tx.findCollectionByNameOrId('quill_invite_links'), { member: id, hash: hash(token), until: Date.now() + WEEK }));
  });
  return { url: `${settings().site.origin}/auth/join?token=${token}` };
}

function find(app, token) {
  const link = orNull(() => app.findFirstRecordByFilter('quill_invite_links', 'hash = {:h} && until > {:now}', { h: hash(token), now: Date.now() }));
  return link && waiting(app, link.getString('member'));
}

/** Puts someone on the invitation they were sent. The link goes with it. */
function accept(tx, i, user) {
  for (const link of tx.findRecordsByFilter('quill_invite_links', 'member = {:m}', '', 0, 0, { m: i.member.id })) tx.delete(link);
  i.member.set('user', user.id);
  tx.save(i.member);
}

function send(e, { status, html, headers }) {
  for (const name in headers) e.response.header().set(name, headers[name]);
  return e.html(status, html);
}
function go(e, to) {
  e.response.header().set('Cache-Control', 'no-store');
  e.response.header().set('Location', to);
  return e.noContent(303);
}
const failed = (text, status) => pages().message('Join a workspace', text, { status });

/** The page for a link: choose a password, or, for someone who has an account, join with it. */
function show(e, token, i, options = {}) {
  const { page, form, hidden, username, newPassword, esc } = pages().parts;
  const note = `<p class="note">${esc(i.workspace.getString('owner_email'))} invited ${esc(i.email)}. This link works once.</p>`;
  const title = `Join “${i.workspace.getString('name')}”`;
  if (!people.byEmail(e.app, i.email)) {
    return page(title, `${note}\n${form('join', `${hidden('token', token)}\n${username(i.email)}\n${newPassword('Choose a password', options)}`, 'Save and join', options)}`, options);
  }
  const me = identify(e);
  if (me && me.email().toLowerCase() === i.email) return page(title, `${note}\n${form('join', hidden('token', token), 'Join', options)}`, options);
  return page(title, me
    ? `${note}\n<p>You are signed in as ${esc(me.email())}. Sign out first, then open this link again.</p>\n<p><a href="/">Continue to Quill</a></p>`
    : `${note}\n<p>There is an account for that address. <a href="/auth/sign-in?next=${encodeURIComponent(`/auth/join?token=${token}`)}">Sign in</a> with it to join.</p>`);
}

function page(e) {
  const token = e.request.url.query().get('token');
  e.request.url.rawQuery = ''; // PocketBase logs the address
  const i = find(e.app, token);
  return send(e, i ? show(e, token, i) : failed(OLD, 410));
}

function join(e) {
  if (!sameOrigin(e)) return send(e, failed('This form was sent from another address.', 403));
  const token = e.request.postFormValue('token');
  let i = null;
  try {
    const succeeded = attempt(e);
    i = find(e.app, token);
    if (!i) return send(e, failed(OLD, 410));
    const there = people.byEmail(e.app, i.email);
    if (there) {
      const me = identify(e);
      if (!me || me.id !== there.id) return send(e, show(e, token, i));
    }
    const password = there ? null : people.chosenPassword(e.request.postFormValue('new-password'), i.email);
    const user = atomic(e.app, (tx) => {
      const now = find(tx, token); // it may have been used or taken back meanwhile
      if (!now) return null;
      let who = there;
      if (!who) {
        who = people.add(tx, { email: now.email });
        people.setPassword(tx, who, password);
        const inviter = orNull(() => tx.findRecordById('users', now.workspace.getString('owner')));
        who.setVerified(!!inviter && people.roleOf(tx, inviter) === settings().roles[0]);
        tx.save(who);
      }
      accept(tx, now, who);
      return who;
    });
    if (!user) return send(e, failed(OLD, 410));
    succeeded();
    if (!there) signIn(e, user);
    return go(e, '/');
  } catch (err) {
    if (!err || !err.problem) throw err;
    const options = { status: err.status, error: err.message, field: err.field, extra: err.headers };
    return send(e, i ? show(e, token, i, options) : pages().message('Join a workspace', '', options));
  }
}

module.exports = { makeLink, page, join };

// Everything under /auth/: the pages, the forms they send, and /auth/me for the app.
const { settings } = require('./settings.js');
const { attempt, forget } = require('./limits.js');
const { identify, sameOrigin, setCookie, signIn, signOut } = require('./request.js');
const { Problem, cookieValue } = require('./util.js');
const people = require('./people.js');
const { pages } = require('./pages.js');
const setupCode = require('./start.js');
const oidc = require('./oidc.js');

const WRONG = 'That email and password don’t match. Try again.';
const OLD_LINK = 'This link has been used, replaced or has expired. Ask for a new one.';

// What a handler returns: a page, { status, html, headers }, or one of these.
const redirect = (location) => ({ status: 303, location });
const json = (status, body, headers) => ({ status, json: body, headers });
/** The app asks for data (browser.js, `account`), and shows it itself. A browser opening a page never asks for JSON. */
const wantsJson = (e) => /\bapplication\/json\b/.test(e.request.header.get('Accept'));
/** The account screens as data: what pages() would show, by the same names. A screen that only asks something isn't there. */
const DATA = {
  account: ({ who }) => json(200, who),
  changePassword: (_, options) => (options ? DATA.refused(options) : null),
  people: ({ people: list }) => json(200, { people: list }),
  addPerson: (_, options) => (options ? DATA.refused(options) : null),
  person: ({ person, mayChange, mayRemove }) => json(200, { ...person, mayChange, mayRemove }),
  confirmRemove: () => null,
  confirmOwnRole: () => json(409, { message: 'You could no longer manage people. Send sure=yes to do it.' }),
  link: ({ account: { id, email }, url, until }) => json(200, { id, email, url, until }),
  refused: ({ status, error, field, extra }) => json(status, { message: error, ...(field ? { field } : {}) }, extra),
};

/** Only paths on this site: anything else would let a link send people elsewhere after signing in. */
function localPath(value) {
  value = String(value ?? '');
  // Browsers read a backslash as a slash and skip tabs and line ends, so neither may appear.
  return /^\/(?![/\\])[^\\\u0000-\u0020\u007f]*$/.test(value) && value.length <= 2000 ? value : settings().home;
}
const signInPath = (next = settings().home) => `/auth/sign-in${next === settings().home ? '' : `?next=${encodeURIComponent(next)}`}`;

const failure = (p) => ({ status: p.status, error: p.message, field: p.field, extra: p.headers });
/** Show the form again, with the reason, when something the person can fix went wrong. */
function retry(work, again) {
  try { return work(); } catch (err) { if (err?.problem) return again(failure(err)); throw err; }
}
const accountOf = (user) => people.shape($app, user);
const isOwner = (who) => who.role === settings().roles[0];

function signInPage(e, form) {
  const { demo } = settings();
  if (!people.count($app)) return redirect('/auth/setup');
  if (!form) {
    const next = localPath(e.request.url.query().get('next'));
    return identify(e) ? redirect(next) : pages().signIn({ next, demo });
  }
  const email = people.normaliseEmail(form('email')), password = form('password');
  return retry(() => {
    if (email.length > 254 || !password || people.tooLong(password)) throw new Problem(WRONG, { status: 401, field: 'password' });
    const succeeded = attempt(e, email);
    const user = people.byEmail($app, email);
    if (!people.checkPassword($app, user, password)) throw new Problem(WRONG, { status: 401, field: 'password' });
    succeeded();
    signIn(e, user); // if the password was changed meanwhile, PocketBase refuses this token
    return redirect(localPath(form('next')));
  }, (options) => pages().signIn({ emailValue: email.slice(0, 254), next: localPath(form('next')), demo }, options));
}

function setup(e, form) {
  if (people.count($app)) return redirect('/auth/sign-in');
  if (!form) return pages().setup();
  const email = people.normaliseEmail(form('email'));
  return retry(() => {
    const succeeded = attempt(e);
    setupCode.assertSetupCode(form('code'));
    succeeded();
    people.assertEmail(email);
    const owner = people.addFirstOwner($app, { email, password: people.chosenPassword(form('new-password'), email) });
    if (!owner) return redirect('/auth/sign-in');
    setupCode.forgetSetupCode();
    signIn(e, owner);
    return redirect(settings().home);
  }, (options) => pages().setup({ code: form('code').slice(0, 40), emailValue: email.slice(0, 254) }, options));
}

function setPassword(e, form) {
  const dead = () => pages().message('Choose a password', OLD_LINK, { status: 410 });
  const token = form ? form('token') : e.request.url.query().get('token');
  e.request.url.rawQuery = ''; // PocketBase logs the address
  if (!form) {
    const user = people.linkPerson($app, token);
    return user ? pages().setPassword({ token, account: accountOf(user) }) : dead();
  }
  let user = null;
  return retry(() => {
    const succeeded = attempt(e);
    user = people.linkPerson($app, token);
    if (!user) return dead();
    succeeded();
    const done = people.redeemLink($app, token, people.chosenPassword(form('new-password'), user.email()));
    if (!done) return dead();
    forget(people.normaliseEmail(done.email()));
    signIn(e, done);
    return redirect(settings().home);
  }, (options) => (user ? pages().setPassword({ token, account: accountOf(user) }, options) : pages().message('Choose a password', 'Nothing was changed.', options)));
}

/** Who is signed in, for the app. In demo mode a visitor who isn't is signed in to the sample account. */
function me(e) {
  const { demo, label } = settings();
  let user = identify(e, { renew: true });
  if (!user && demo) {
    user = people.sample($app);
    if (user) signIn(e, user);
  }
  if (!user) return json(401, { message: 'Nobody is signed in.' });
  const { id, email, name, role } = accountOf(user);
  return json(200, { id, email, name, role, demo, label });
}

/** The signed-in person, or where to go to become one. `next` must be an address that can simply be opened. */
function signedIn(e, form, next) {
  const user = identify(e, { renew: !form });
  if (wantsJson(e)) {
    // A page says whose it is, in case someone else has signed in since, in another tab.
    const whose = e.request.header.get('X-Session-Person');
    if (!user || (whose && whose !== user.id)) return { toSignIn: json(401, { message: 'Sign in first.' }) };
  }
  return user ? { user, who: accountOf(user) } : { toSignIn: redirect(signInPath(next)) };
}

const notInDemo = () => { if (settings().demo) throw new Problem('Accounts can’t be changed in the demo.', { status: 403 }); };
const DONE = { password: 'Password changed. You are signed out everywhere else.', removed: 'Removed.' };

function account(e, path, form) {
  const asData = wantsJson(e);
  // An app that shows these itself has no pages here to open.
  if (!asData && settings().accountPage === 'app') return form ? null : redirect(settings().home);
  const { user, who, toSignIn } = signedIn(e, form, form ? '/auth/account' : `/auth${path}`);
  if (toSignIn) return toSignIn;
  const show = asData ? DATA : pages();
  const note = DONE[e.request.url.query().get('done')] ?? '';
  try {
    if (form) notInDemo();
    if (path === '/account') {
      const rows = settings().accountRows;
      return form ? null : show.account({ who, people: isOwner(who) ? people.count($app) : undefined, rows: rows ? rows({ user, who }) : [] }, { note });
    }
    if (path === '/account/password') return form ? retry(() => changePassword(e, user, form), (options) => show.changePassword({ who }, options)) : show.changePassword({ who });
    if (path !== '/people' && !path.startsWith('/people/')) return null;
    if (!isOwner(who)) throw new Problem(`Only the ${settings().roles[0]} can do that.`, { status: 403 });
    return managePeople(path, who, form, { note }, show);
  } catch (err) {
    if (!err?.problem) throw err;
    return show.refused(failure(err), isOwner(who) && path.startsWith('/people/'));
  }
}

function changePassword(e, user, form) {
  const email = people.normaliseEmail(user.email());
  const password = people.chosenPassword(form('new-password'), email);
  const succeeded = attempt(e, email);
  if (!people.checkPassword($app, user, form('password'))) throw new Problem('The current password is wrong.', { status: 403, field: 'password' });
  succeeded();
  $app.runInTransaction((tx) => people.setPassword(tx, user, password));
  signIn(e, user); // the old sign-in ended with the old password
  return redirect('/auth/account?done=password');
}

/** The screens for managing people. `who` is an owner. */
function managePeople(path, who, form, options, show) {
  const { roles } = settings();
  if (path === '/people') return form ? null : show.people({ people: people.list($app) }, options);
  if (path === '/people/add') {
    if (!form) return show.addPerson({});
    const [email, name, role] = ['person-email', 'person-name', 'role'].map((field) => form(field));
    return retry(() => {
      const added = people.add($app, { email, name, role });
      return show.link({ account: accountOf(added), added: true, ...people.passwordLink($app, added) });
    }, (failed) => show.addPerson({ emailValue: email.slice(0, 254), name: name.slice(0, 100), role }, { ...failed, field: failed.field === 'email' ? 'person-email' : failed.field }));
  }
  const [, id, step] = /^\/people\/([a-z0-9]+)(?:\/(role|link|remove))?$/i.exec(path) ?? [];
  if (!id) return null;
  const user = people.find($app, id);
  if (!user) throw new Problem('There is no such person.', { status: 404 });
  const person = accountOf(user), self = person.id === who.id;
  const back = `/auth/people/${person.id}`;
  const mayChange = !self || people.owners($app) > 1;
  if (!step) return form ? null : show.person({ person, mayChange, mayRemove: !self }, options);
  if (step === 'remove') {
    if (self) throw new Problem('You can’t remove yourself.');
    if (!form) return show.confirmRemove(person);
    people.remove($app, user);
    return redirect('/auth/people?done=removed');
  }
  if (!form) return redirect(back); // a link is shown only once
  if (step === 'link') return show.link({ account: person, ...people.passwordLink($app, user) });
  // Giving up managing people can't be undone by the same person, so a slip of the finger shouldn't do it.
  const role = form('role');
  if (self && mayChange && roles.includes(role) && role !== person.role && form('sure') !== 'yes') return show.confirmOwnRole(person, role);
  people.setRole($app, user, role);
  return redirect(self && role !== person.role ? '/auth/account' : back);
}

function oidcRoutes(e, path) {
  const { oidc: provider, demo, flowCookie } = settings();
  if (!provider) return null;
  const params = e.request.url.query();
  try {
    if (path === '/oidc/start') {
      const { location, flow } = oidc.start(localPath(params.get('next')));
      setCookie(e, flowCookie, flow, 600);
      return redirect(location);
    }
    if (path !== '/oidc/callback') return null;
    const remembered = cookieValue(e, flowCookie);
    setCookie(e, flowCookie, '', 0);
    e.request.url.rawQuery = '';
    const succeeded = attempt(e);
    const { subject, email, next } = oidc.finish(params, remembered);
    const found = email && people.byEmail($app, email);
    if (!found || !people.bindIdentity($app, found, provider.issuer, subject)) {
      throw new Problem(`${provider.name} didn’t confirm an email address that has an account here.`, { status: 403 });
    }
    succeeded();
    signIn(e, found);
    return redirect(localPath(next));
  } catch (err) {
    if (!err?.problem) console.log(`Sign-in with ${provider.name} failed:`, err?.message ?? err);
    return pages().signIn({ demo }, err?.problem ? failure(err) : { status: 502, error: `Signing in with ${provider.name} didn’t work. The server’s log says why.` });
  }
}

/** What the form sent, or null when a page is only being looked at. */
function formOf(e) {
  if (e.request.method !== 'POST') return null;
  if (!sameOrigin(e)) {
    const { appName, site } = settings();
    throw new Problem(`This form was sent from another address. Open ${appName} at ${site.origin}, or set PUBLIC_URL to the address you use.`, { status: 403 });
  }
  return (name) => e.request.postFormValue(name);
}

function answer(e) {
  const path = e.request.url.path.slice('/auth'.length);
  const form = formOf(e);
  if (path === '/me' && !form) return me(e);
  if (path === '/sign-in') return signInPage(e, form);
  if (path === '/setup') return setup(e, form);
  if (path === '/set-password') return setPassword(e, form);
  if (path === '/sign-out' && form) { signOut(e); return redirect('/auth/sign-in'); }
  if (path.startsWith('/oidc/') && !form) return oidcRoutes(e, path);
  if (settings().accountPage !== false && /^\/(account|people)(\/|$)/.test(path)) return account(e, path, form);
  return null;
}

function respond(e, work) {
  let out;
  try {
    out = work() ?? (wantsJson(e) ? json(404, { message: 'There is nothing here.' }) : pages().message('Not found', 'There is nothing here.', { status: 404 }));
    if (out.location && wantsJson(e)) out = e.request.method === 'POST' ? json(200, {}) : json(404, { message: 'There is nothing here.' }); // done: where to go next is the app's business
  } catch (err) {
    if (!err?.problem) throw err;
    out = wantsJson(e) ? DATA.refused(failure(err)) : pages().message('That didn’t work', err.message, { status: err.status, extra: err.headers });
  }
  const headers = e.response.header();
  headers.set('Cache-Control', 'no-store, no-transform');
  for (const [name, value] of Object.entries(out.headers ?? {})) headers.set(name, value);
  if (out.location) { headers.set('Location', out.location); return e.noContent(out.status); }
  return out.json ? e.json(out.status, out.json) : e.html(out.status, out.html);
}
const handle = (e) => respond(e, () => answer(e));

/**
 * A screen of the app's own among the account screens. `work` gets { user, who, form, ui, asData } and returns ui.screen(...),
 * redirect(path), json(status, body) when `asData` (the app asked for data), or nothing for "not found". See README.md.
 */
const accountScreen = (e, work) => respond(e, () => {
  const form = formOf(e);
  const { user, who, toSignIn } = signedIn(e, form, form ? '/auth/account' : e.request.url.path);
  return toSignIn ?? work({ user, who, form, ui: pages().ui, asData: wantsJson(e) });
});

module.exports = { handle, accountScreen, redirect, json, Problem };

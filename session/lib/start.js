// Before serving, and before a command: make what this folder needs, and close what the app doesn't use. All of it is
// checked on every start, so a restored or moved database ends up the same.
const { DAY, settings } = require('./settings.js');
const { ADDRESS_HEADER } = require('./request.js');
const { Problem, orNull } = require('./util.js');
const people = require('./people.js');

/** Save only when something differs: saving a collection or the settings makes the running server read them again. */
function change(app, model, edit) {
  const was = JSON.stringify(model);
  edit(model);
  if (JSON.stringify(model) !== was) app.save(model);
}

/** `waiting`: added, and yet to choose a password. A database from before it says so only of those with an unused link. */
function waitingField(app) {
  const c = app.findCollectionByNameOrId('session_people');
  if (c.fields.getByName('waiting')) return;
  c.fields.add(new Field({ type: 'bool', name: 'waiting' }));
  app.save(c);
  app.db().newQuery('UPDATE session_people SET waiting = TRUE WHERE user IN (SELECT user FROM session_links) AND user IN (SELECT id FROM users WHERE verified = FALSE)').execute();
}

function prepare(app) {
  const s = settings();
  app.runAllMigrations();
  const users = app.findCollectionByNameOrId('users');

  const own = (name, fields, indexes) => {
    if (orNull(() => app.findCollectionByNameOrId(name))) return;
    app.save(new Collection({ // no rules: only code on the server gets in
      type: 'base', name, indexes,
      fields: [{ type: 'relation', name: 'user', required: true, collectionId: users.id, maxSelect: 1, cascadeDelete: true }, ...fields],
    }));
  };
  const text = (name, max) => ({ type: 'text', name, required: true, max });
  own('session_people', [text('role', 50), { type: 'bool', name: 'sample' }, { type: 'bool', name: 'waiting' }], ['CREATE UNIQUE INDEX idx_session_people_user ON session_people (user)']);
  own('session_links', [text('hash', 64), { type: 'date', name: 'expires', required: true }], ['CREATE UNIQUE INDEX idx_session_links_hash ON session_links (hash)']);
  own('session_identities', [text('issuer', 500), text('subject', 500)], [
    'CREATE UNIQUE INDEX idx_session_identities_subject ON session_identities (issuer, subject)',
    'CREATE UNIQUE INDEX idx_session_identities_user ON session_identities (issuer, user)',
  ]);
  waitingField(app);

  const self = 'id = @request.auth.id';
  change(app, users, (c) => {
    c.createRule = null; // sign-up is closed
    c.updateRule = s.usersRules.updateRule ?? null;
    c.deleteRule = null;
    c.manageRule = null;
    c.listRule = s.usersRules.listRule ?? self;
    c.viewRule = s.usersRules.viewRule ?? self;
    c.passwordAuth.enabled = false; // PocketBase's own way in; ours checks the password itself
    c.oauth2.enabled = false;
    c.otp.enabled = false;
    c.mfa.enabled = false;
    c.authAlert.enabled = false;
    c.authToken.duration = s.sessionDays * DAY;
  });

  change(app, app.settings(), (c) => {
    c.meta.appName = s.appName;
    c.meta.appURL = s.site.origin;
    c.trustedProxy.headers = [ADDRESS_HEADER]; // request.js always writes it
    c.trustedProxy.useLeftmostIP = false;
    c.rateLimits.enabled = true;
    c.rateLimits.rules = s.rateLimits ?? [
      { label: '*:auth', maxRequests: 2, duration: 3 }, // the admins', when the admin UI is on
      { label: '*:create', audience: '@guest', maxRequests: 20, duration: 5 },
      { label: '/api/batch', maxRequests: 3, duration: 1 },
      { label: '/api/', maxRequests: 300, duration: 10 },
      { label: '/auth/', maxRequests: 100, duration: 10 },
    ];
    c.backups.cron = s.backups?.cron ?? '0 3 * * *';
    c.backups.cronMaxKeep = s.backups?.keep ?? 3;
  });
}

const CODE = 'session:setup-code';
function start(e) {
  const s = settings();
  prepare(e.app);
  if (!s.adminUi) e.installerFunc = null; // PocketBase would print a link that makes an admin
  if (s.demo && !people.sample(e.app)) {
    throw new Error('Demo mode lets anyone in, so it only starts on a database made by the sample-data command, with no other accounts. This is not one.');
  }
  if (s.demo) console.log('Demo mode: every visitor is signed in to the sample account.');
  if (s.unprotected) console.log(`PUBLIC_URL is ${s.site.origin}: without https, passwords cross the network unprotected.`);
  if (people.count(e.app)) return;
  const code = $security.randomStringWithAlphabet(12, '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'); // none that look alike
  $app.store().set(CODE, code);
  console.log(`\nNobody owns this ${s.appName} yet. Open ${s.site.origin}/auth/setup and enter this code:\n\n    ${code.match(/.{4}/g).join('-')}\n\nIt works once, and changes whenever the server restarts.\n`);
}

const tidyCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function assertSetupCode(code) {
  const right = $app.store().get(CODE);
  if (!right || !$security.equal(tidyCode(code), right)) throw new Problem('That isn’t the code in the server’s log. It changes when the server restarts.', { status: 403, field: 'code' });
}

module.exports = { prepare, start, assertSetupCode, forgetSetupCode: () => $app.store().remove(CODE) };

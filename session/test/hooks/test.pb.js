// Only for the tests: an app with one private collection, and the levers they need.
require(`${__hooks}/session/hook.js`);

$app.onServe().bindFunc((e) => {
  const app = e.app;
  try { app.findCollectionByNameOrId('notes'); return e.next(); } catch { /* first start */ }
  const mine = 'user = @request.auth.id';
  app.save(new Collection({
    type: 'base', name: 'notes', listRule: mine, viewRule: mine, createRule: `@request.auth.id != "" && ${mine}`, updateRule: mine, deleteRule: mine,
    fields: [
      { type: 'relation', name: 'user', required: true, collectionId: app.findCollectionByNameOrId('users').id, maxSelect: 1, cascadeDelete: true },
      { type: 'text', name: 'text' }, { type: 'file', name: 'file', maxSelect: 1, maxSize: 100000, protected: true },
    ],
  }));
  const settings = app.settings();
  settings.batch.enabled = true;
  app.save(settings);
  return e.next();
});

// A sign-in that ends in ?seconds=. 
routerAdd('GET', '/test/token', (e) => {
  const q = e.request.url.query();
  const user = $app.findAuthRecordByEmail('users', q.get('email'));
  return e.json(200, { token: $security.createJWT({ id: user.id, type: 'auth', collectionId: user.collection().id, refreshable: true },
    user.tokenKey() + user.collection().authToken.secret, Number(q.get('seconds'))) });
});
routerAdd('POST', '/test/expire-links', (e) => {
  for (const link of $app.findRecordsByFilter('session_links', 'id != ""')) { link.set('expires', '2020-01-01 00:00:00.000Z'); $app.save(link); }
  return e.noContent(204);
});
// A password chosen in some way of the app's own, which confirms no address.
routerAdd('POST', '/test/join', (e) => {
  const people = require(`${__hooks}/session/lib/people.js`);
  people.setPassword($app, people.add($app, { email: e.request.url.query().get('email') }), 'a long invented password');
  return e.noContent(204);
});
// The database as it was before `waiting`.
routerAdd('POST', '/test/before-waiting', (e) => {
  const c = $app.findCollectionByNameOrId('session_people');
  c.fields.removeByName('waiting');
  $app.save(c);
  return e.noContent(204);
});
routerAdd('GET', '/test/dump', (e) => {
  const rows = (name) => $app.findRecordsByFilter(name, 'id != ""').map((r) => r.fieldsData());
  return e.json(200, { links: rows('session_links'), people: rows('session_people'), settings: $app.settings(), users: $app.findCollectionByNameOrId('users') });
});
// A screen of the app's own.
routerAdd('GET', '/auth/notes', (e) => require(`${__hooks}/notes.js`).screen(e));
routerAdd('POST', '/auth/notes', (e) => require(`${__hooks}/notes.js`).screen(e), $apis.bodyLimit(10000));
routerAdd('GET', '/test/address', (e) => e.json(200, { address: e.realIP() }));
$app.rootCmd.addCommand(new Command({ use: 'sample-data', run: () => {
  require(`${__hooks}/session/lib/start.js`).prepare($app);
  try { require(`${__hooks}/session/lib/people.js`).createSample($app); } catch (e) { console.log(e.message); $os.exit(1); }
} }));

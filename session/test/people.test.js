import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { GOOD, OWNER, server } from './helper.js';

const NEW = 'another long password';

test('links: once, replaced by the next, a week for someone new and a day for a reset, stored as a hash', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const page = await owner.go('/auth/people/add', { form: { 'person-email': 'New@example.com', 'person-name': 'A <b>', role: 'member' } });
  const html = await page.text();
  const token = s.tokenIn(html);
  assert.ok(html.includes(`${s.site}/auth/set-password?token=${token}`));
  const days = async () => (Date.parse((await s.dump()).links[0].expires) - Date.now()) / 86400_000;
  assert.ok(Math.abs(await days() - 7) < 0.01);
  const { links } = await s.dump();
  assert.equal(links[0].hash, createHash('sha256').update(token).digest('hex'));

  const b = s.browser();
  assert.equal((await b.signIn('new@example.com', GOOD)).status, 401, 'no password yet');
  for (let i = 0; i < 2; i++) assert.match(await (await b.go(`/auth/set-password?token=${token}`)).text(), /For new@example.com\. This link works once/); // looking doesn't use it up
  assert.equal((await s.useLink(b, token, 'short')).status, 400);
  assert.equal((await s.useLink(b, 'x'.repeat(43))).status, 410);
  // Two at once: one wins.
  const both = await Promise.all([s.useLink(b, token), s.useLink(s.browser(), token)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [303, 410]);
  assert.equal((await s.useLink(s.browser(), token, NEW)).status, 410);
  assert.equal((await s.browser().go(`/auth/set-password?token=${token}`)).status, 410);
  assert.equal((await s.browser().signIn('new@example.com', GOOD)).status, 303);

  const first = s.tokenIn(s.people('link', 'new@example.com').out);
  assert.ok(Math.abs(await days() - 1) < 0.01);
  const second = s.tokenIn(s.people('link', 'new@example.com').out);
  assert.equal((await s.useLink(s.browser(), first, NEW)).status, 410, 'replaced');
  await fetch(`${s.at}/test/expire-links`, { method: 'POST' });
  assert.equal((await s.useLink(s.browser(), second, NEW)).status, 410, 'expired');

  // A reset ends that person's other sign-ins.
  const phone = s.browser();
  await phone.signIn('new@example.com', GOOD);
  const third = s.tokenIn(s.people('link', 'new@example.com').out);
  assert.equal((await s.useLink(s.browser(), third, NEW)).status, 303);
  assert.equal(await phone.who(), null);
  assert.equal((await s.browser().signIn('new@example.com', GOOD)).status, 401);
  // No link was written down anywhere, PocketBase's request log included.
  await new Promise((r) => setTimeout(r, 4000));
  await s.stop();
  for (const file of ['data.db', 'data.db-wal', 'auxiliary.db', 'auxiliary.db-wal']) {
    let bytes; try { bytes = readFileSync(join(s.dir, file)); } catch { continue; }
    if (file === 'auxiliary.db') assert.ok(bytes.includes('/auth/set-password'), 'the log was looked at');
    for (const secret of [token, first, second, third]) assert.ok(!bytes.includes(secret), `${file} holds a link`);
  }
});

test('what people still lack: a password, a confirmed address, or nothing', async (t) => {
  const s = await server(t, { keep: true });
  const owner = await s.claim();
  const added = await (await owner.go('/auth/people/add', { form: { 'person-email': 'added@example.com', role: 'member' } })).text();
  await s.join(owner, 'done@example.com');
  await fetch(`${s.at}/test/join?email=joined@example.com`, { method: 'POST' });
  const b = s.browser();
  assert.equal((await b.signIn('joined@example.com', GOOD)).status, 303);
  const expected = { 'added@example.com': 'No password yet', 'joined@example.com': 'Address not confirmed', 'done@example.com': '', [OWNER]: '' };
  const check = async (at, who) => {
    const page = await (await who.go('/auth/people')).text(), list = at.people('list').out;
    for (const [email, lacks] of Object.entries(expected)) {
      const [, id, sub] = new RegExp(`people/(\\w{15})"><span class="text"><b>${email}</b>(?:<span class="sub">(.*?)</span>)?`).exec(page);
      assert.equal(sub ?? '', lacks, email);
      const own = await (await who.go(`/auth/people/${id}`)).text();
      for (const words of ['No password yet', 'Address not confirmed']) assert.equal(own.includes(words), words === lacks, `${email}: ${words}`);
      assert.match(list, new RegExp(`${email} {2}\\w+${lacks && ` {2}\\(${lacks.toLowerCase()}\\)`}\\n`));
    }
  };
  await check(s, owner);
  // A database from before this was kept is told apart by the link that waits.
  await fetch(`${s.at}/test/before-waiting`, { method: 'POST' });
  await s.stop();
  const again = await server(t, { dir: s.dir });
  const o = again.browser();
  await o.signIn(OWNER, GOOD);
  await check(again, o);
  // A link from the owner confirms the address; one used for the first time gives a password too.
  assert.equal((await again.useLink(again.browser(), s.tokenIn(added))).status, 303);
  assert.equal((await again.useLink(again.browser(), s.tokenIn(again.people('link', 'joined@example.com').out), NEW)).status, 303);
  Object.assign(expected, { 'added@example.com': '', 'joined@example.com': '' });
  await check(again, o);
});

test('changing the password ends the other sign-ins and links, not this one', async (t) => {
  const s = await server(t);
  const b = await s.claim();
  const other = s.browser();
  await other.signIn(OWNER, GOOD);
  const token = s.tokenIn(s.people('link', OWNER).out);
  const wrong = await b.go('/auth/account/password', { form: { password: 'not the password', 'new-password': NEW } });
  assert.equal(wrong.status, 403);
  assert.match(await wrong.text(), /current password is wrong/);
  assert.ok(await other.who());
  const changed = await b.go('/auth/account/password', { form: { password: GOOD, 'new-password': NEW } });
  assert.deepEqual([changed.status, changed.headers.get('location')], [303, '/auth/account?done=password']);
  assert.match(await (await b.go('/auth/account?done=password')).text(), /role="status">Password changed/);
  assert.equal((await b.who()).email, OWNER);
  assert.equal(await other.who(), null);
  assert.equal((await other.go('/api/collections/notes/records')).status, 401);
  assert.equal((await s.useLink(s.browser(), token)).status, 410);
  assert.equal((await s.browser().signIn(OWNER, NEW)).status, 303);
});

test('guessing the current password is limited too', async (t) => {
  const s = await server(t, { limits: { perAccount: 3 } });
  const b = await s.claim();
  const answers = [];
  for (let i = 0; i < 4; i++) answers.push((await b.go('/auth/account/password', { form: { password: 'not the password', 'new-password': NEW } })).status);
  assert.deepEqual(answers, [403, 403, 403, 429]);
});

test('roles: only owners manage people, and one always remains', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  const member = await s.join(owner, 'member@example.com');
  const ids = { owner: (await owner.who()).id, member: (await member.who()).id };
  assert.equal((await member.who()).role, 'member');
  const text = async (b, path) => (await b.go(path)).text();
  assert.doesNotMatch(await text(member, '/auth/account'), /People/, 'a member has no such row');
  assert.match(await text(owner, '/auth/account'), /href="\/auth\/people">.*People.*>2</);
  assert.match(await text(owner, '/auth/people'), /member@example\.com/);

  const person = `/auth/people/${ids.member}`;
  const posts = [['/auth/people/add', { 'person-email': 'x@example.com', role: 'member' }], [`/auth/people/${ids.owner}/link`, {}], [`${person}/role`, { role: 'owner' }], [`/auth/people/${ids.owner}/remove`, {}]];
  for (const [path, form] of [...posts, ...['/auth/people', '/auth/people/add', person, `${person}/remove`, '/auth/people/nobody'].map((p) => [p])]) {
    const res = await member.go(path, { form });
    assert.equal(res.status, 403, path);
    assert.ok(!(await res.text()).includes(OWNER), path);
    assert.equal((await s.browser().go(path, { form })).headers.get('location'), `/auth/sign-in?next=${encodeURIComponent(form ? '/auth/account' : path)}`);
  }
  for (const [path, form] of posts) assert.equal((await owner.go(path, { form, origin: 'https://elsewhere.test' })).status, 403, path);
  assert.equal((await s.dump()).people.length, 2);
  assert.equal((await member.who()).role, 'member');
  // Nor through PocketBase itself.
  const patch = (b, id, json) => b.go(`/api/collections/users/records/${id}`, { method: 'PATCH', json });
  assert.equal((await patch(member, ids.member, { name: 'x', email: 'y@example.com' })).status, 403);
  assert.equal((await owner.go(`/api/collections/users/records/${ids.member}`, { method: 'DELETE' })).status, 403);
  assert.equal((await owner.go('/api/collections/users/records', { json: { email: 'z@example.com', password: GOOD, passwordConfirm: GOOD } })).status, 403);
  assert.equal((await (await member.go('/api/collections/users/records')).json()).items.length, 1, 'only themselves');
  for (const name of ['session_people', 'session_links', 'session_identities']) assert.equal((await owner.go(`/api/collections/${name}/records`)).status, 403, name);

  assert.equal((await owner.go('/auth/people/add', { form: { 'person-email': 'MEMBER@example.com', role: 'member' } })).status, 409);
  assert.equal((await owner.go(`/auth/people/${ids.owner}/role`, { form: { role: 'member' } })).status, 400);
  assert.equal((await owner.go(`${person}/role`, { form: { role: 'king' } })).status, 400);
  assert.equal((await owner.go(`/auth/people/${ids.owner}/remove`, { form: {} })).status, 400);
  for (const path of ['nobody/role', 'nobody/link', 'nobody/remove', '%22', `${ids.member}/link/more`]) for (const form of [undefined, {}]) assert.equal((await owner.go(`/auth/people/${path}`, { form })).status, 404, path);
  for (const path of ['nobody', `${ids.member}/dance`]) assert.equal((await owner.go(`/auth/people/${path}`)).status, 404, path);
  assert.equal((await owner.go(`${person}/link`)).headers.get('location'), person, 'a link is shown only once');

  // The only owner can't give that up or leave, so isn't offered it.
  const self = await text(owner, `/auth/people/${ids.owner}`);
  assert.doesNotMatch(self, /name="role"|Remove/);
  const made = await owner.go(`${person}/role`, { form: { role: 'owner' } });
  assert.deepEqual([made.status, made.headers.get('location')], [303, person]);
  assert.match(await text(owner, person), /value="owner" aria-pressed="true"/);
  assert.match(await text(member, '/auth/people'), /Add a person/, 'at once');
  const now = await text(owner, `/auth/people/${ids.owner}`);
  assert.match(now, /name="role"/, 'with a second owner it can be changed');
  assert.doesNotMatch(now, /Remove/);
  const down = (form) => owner.go(`/auth/people/${ids.owner}/role`, { form: { role: 'editor', ...form } });
  assert.match(await (await down()).text(), /Change your own role\?/);
  assert.equal((await owner.who()).role, 'owner', 'asked first');
  assert.equal((await down({ sure: 'yes' })).headers.get('location'), '/auth/account');
  assert.equal((await owner.go('/auth/people')).status, 403);

  // Removing asks first, and says what goes.
  await owner.note('mine');
  const other = `/auth/people/${ids.owner}`;
  assert.match(await text(member, `${other}/remove`), /Remove owner@example.com\?[^]*Their &lt;notes&gt; go too\./);
  assert.ok(await owner.who());
  assert.equal((await member.go(`${other}/remove`, { form: {} })).headers.get('location'), '/auth/people?done=removed');
  assert.equal(await owner.who(), null);
  assert.equal((await s.dump()).people.length, 1);
});

test('every account screen: title, way back, labels, and names and addresses as text', async (t) => {
  const s = await server(t);
  const owner = await s.claim();
  await owner.go('/auth/people/add', { form: { 'person-email': 'a@example.com', 'person-name': '<i>A"', role: 'editor' } });
  const id = /people\/(\w{15})"><span class="text"><b>&lt;i/.exec(await (await owner.go('/auth/people')).text())[1];
  const person = `/auth/people/${id}`;
  const screens = [['/auth/account', 'Account', '/', 'Close'], ['/auth/account/password', 'Change password', '/auth/account', 'Back to Account'], ['/auth/people', 'People', '/auth/account', 'Back to Account'], ['/auth/people/add', 'Add a person', '/auth/people', 'Back to People'],
    [person, '&lt;i&gt;A&quot;', '/auth/people', 'Back to People'], [`${person}/remove`, 'Remove &lt;i&gt;A&quot;?', person, 'Back to &lt;i&gt;A&quot;'], ['/auth/notes', 'Your notes', '/auth/account', 'Back to Account']];
  for (const [path, title, back, label] of screens) {
    const res = await owner.go(path), page = await res.text();
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), 'no-store, no-transform', path);
    assert.deepEqual([...page.matchAll(/<h1>(.*?)<\/h1>/g)].map((m) => m[1]), [title], path);
    assert.ok(new RegExp(`<a class="(back|close)" href="${back}" aria-label="${label}">`).test(page), path);
    assert.ok(!page.includes('<i>'), path);
    assert.doesNotMatch(page, / style="| on\w+="/, 'the policy allows neither');
    for (const [, field] of page.matchAll(/<input id="([^"]+)"/g)) assert.ok(page.includes(`<label for="${field}">`), field);
  }
  // What was typed is still there after a mistake, next to the reason.
  const again = await (await owner.go('/auth/people/add', { form: { 'person-email': 'nonsense', 'person-name': 'Robin', role: 'editor' } })).text();
  assert.match(again, /value="nonsense" aria-describedby="problem" aria-invalid="true"/);
  assert.match(again, /value="Robin"/);
  assert.match(again, /value="editor" checked/);
});

test('an app’s own row and screen', async (t) => {
  const s = await server(t);
  const owner = await s.claim(), member = await s.join(owner, 'member@example.com');
  const id = (await (await owner.note('One <b>')).json()).id;
  assert.match(await (await owner.go('/auth/account')).text(), /href="\/auth\/notes">.*Your notes.*>1</);
  const page = await (await owner.go('/auth/notes')).text();
  assert.match(page, /One &lt;b&gt;/);
  assert.match(page, /aria-label="Remove One &lt;b&gt;">Remove</);
  assert.match(page, /all &lt;of&gt; them/);
  assert.equal((await s.browser().go('/auth/notes')).headers.get('location'), '/auth/sign-in?next=%2Fauth%2Fnotes');
  assert.equal((await s.browser().go('/auth/notes', { form: { id } })).headers.get('location'), '/auth/sign-in?next=%2Fauth%2Faccount');
  assert.equal((await member.go('/auth/notes', { form: { id } })).status, 404);
  assert.equal((await owner.go('/auth/notes', { form: { id }, origin: 'https://elsewhere.test' })).status, 403);
  assert.equal((await owner.notes()).items.length, 1);
  assert.equal((await owner.go('/auth/notes', { form: { id } })).status, 303);
  assert.equal((await owner.notes()).items.length, 0);
});

test('accountPage: false takes all the account screens away', async (t) => {
  const s = await server(t, { env: { TEST_ACCOUNT_PAGE: 'off' } });
  const b = await s.claim();
  const { id } = await b.who();
  for (const path of ['account', 'account/password', 'people', 'people/add', `people/${id}`, `people/${id}/link`, `people/${id}/remove`]) for (const form of [undefined, {}]) assert.equal((await b.go(`/auth/${path}`, { form })).status, 404, path);
});

test('an app that shows the account screens itself gets them as data', async (t) => {
  const s = await server(t, { env: { TEST_ACCOUNT_PAGE: 'app' }, limits: { perAccount: 3 } });
  const owner = await s.claim();
  const ask = async (b, path, form, init = {}) => {
    const res = await b.go(`/auth${path}`, { form, ...init, headers: { accept: 'application/json', ...init.headers } });
    assert.match(res.headers.get('content-type'), /json/, path);
    assert.equal(res.headers.get('cache-control'), 'no-store, no-transform', path);
    return { status: res.status, ...await res.json() };
  };
  const added = await ask(owner, '/people/add', { 'person-email': 'member@example.com', role: 'member' });
  const member = s.browser();
  await s.useLink(member, s.tokenIn(added.url));
  const { id } = await member.who(), { id: self } = await owner.who();
  for (const path of ['account', 'account/password', 'people', `people/${id}`]) assert.equal((await owner.go(`/auth/${path}`)).headers.get('location'), '/', path);
  assert.equal((await owner.go(`/auth/people/${id}/remove`, { form: {} })).status, 404);

  assert.deepEqual((({ email, role }) => ({ email, role }))(await ask(member, '/account')), { email: 'member@example.com', role: 'member' });
  assert.equal((await ask(owner, '/people')).people.length, 2);
  assert.deepEqual((({ mayChange, mayRemove }) => [mayChange, mayRemove])(await ask(owner, `/people/${self}`)), [false, false]);
  for (const [path, form] of [['/people'], [`/people/${self}`], [`/people/${self}/link`, {}], [`/people/${id}/role`, { role: 'owner' }]]) {
    assert.deepEqual(await ask(member, path, form), { status: 403, message: 'Only the owner can do that.' }, path);
    assert.equal((await ask(s.browser(), path, form)).status, 401, path);
    assert.equal((await ask(owner, path, form, { headers: { 'x-session-person': id } })).status, 401, 'someone else’s page');
    if (form) assert.equal((await ask(owner, path, form, { origin: 'https://elsewhere.test' })).status, 403, path);
  }
  for (const path of ['/people/nobody', '/people/add', `/people/${id}/link`, `/people/${id}/remove`, '/account/password']) assert.equal((await ask(owner, path)).status, 404, path);
  assert.equal((await ask(owner, '/people/add', { 'person-email': 'nonsense', role: 'member' })).field, 'person-email');
  assert.deepEqual(await ask(owner, `/people/${id}/role`, { role: 'owner' }), { status: 200 });
  assert.equal((await ask(owner, `/people/${self}/role`, { role: 'member' })).status, 409);
  assert.equal((await owner.who()).role, 'owner', 'asked first');
  assert.equal((await ask(owner, `/people/${self}/role`, { role: 'member', sure: 'yes' })).status, 200);
  assert.equal((await ask(owner, '/people')).status, 403);
  assert.deepEqual(await ask(owner, '/notes'), { status: 200, notes: [] });

  const change = (password) => ask(member, '/account/password', { password, 'new-password': NEW });
  assert.equal((await change('not the password')).field, 'password');
  assert.deepEqual(await change(GOOD), { status: 200 });
  assert.equal((await member.who()).email, 'member@example.com');
  assert.deepEqual([(await change('no')).status, (await change('no')).status, (await change('no')).status, (await change('no')).status], [403, 403, 403, 429]);
  assert.deepEqual(await ask(member, `/people/${self}/remove`, {}), { status: 200 });
  assert.equal(await owner.who(), null);
});

test('the command in the container', async (t) => {
  const s = await server(t);
  assert.match(s.people('add', OWNER, 'member').out, /first account must be owner/);
  const made = s.people('add', OWNER);
  assert.equal(made.code, 0);
  assert.ok(made.out.includes(`${s.site}/auth/set-password?token=`));
  const b = s.browser();
  assert.equal((await s.useLink(b, s.tokenIn(made.out))).status, 303);
  assert.equal((await b.who()).role, 'owner');
  s.people('add', 'second@example.com', 'member', 'Second', 'Person');
  assert.match(s.people('list').out, /owner@example\.com {2}owner\nsecond@example\.com {2}member {2}Second Person {2}\(no password yet\)/);
  assert.equal(s.people('role', 'second@example.com', 'owner').code, 0);
  assert.equal(s.people('sign-out', OWNER).code, 0);
  assert.equal(await b.who(), null);
  assert.equal(s.people('remove', OWNER).code, 0);
  assert.deepEqual([s.people('remove', 'second@example.com').code, s.people('link', 'nobody@example.com').code, s.people('dance').code, s.people('help').code], [1, 1, 1, 0]);
});

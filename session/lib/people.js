// People, their roles, and the one-time links that let them set a password. The accounts are PocketBase's own `users`;
// what it has no place for is in three collections that only this folder can reach.
const { settings } = require('./settings.js');
const { Problem, atomic, orNull } = require('./util.js');

const MIN_LENGTH = 12;
const MAX_LENGTH = 70; // bcrypt reads 72 bytes
const HOUR = 3600_000;
const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ');
const normaliseEmail = (email) => String(email ?? '').trim().toLowerCase();
function assertEmail(email) {
  if (email.length > 254 || !/^[^\s@<>"]+@[^\s@<>"]+\.?[^\s@<>"]+$/.test(email)) throw new Problem('Enter an email address.', { field: 'email' });
}
// The same password typed on two keyboards can arrive as different characters.
const tidyPassword = (password) => String(password ?? '').normalize('NFKC');
const tooLong = (password) => unescape(encodeURIComponent(password)).length > MAX_LENGTH;

function chosenPassword(password, email = '') {
  password = tidyPassword(password);
  const problem = (message) => new Problem(message, { field: 'new-password' });
  if ([...password].length < MIN_LENGTH) throw problem(`Use at least ${MIN_LENGTH} characters.`);
  if (tooLong(password)) throw problem(`Use at most ${MAX_LENGTH} characters (accents and symbols count for more than one).`);
  if (password.trim().toLowerCase() === email || new Set(password).size < 4) throw problem('That password is too easy to guess.');
  return password;
}

const find = (app, id) => orNull(() => app.findRecordById('users', String(id ?? '')));
const byEmail = (app, email) => orNull(() => app.findAuthRecordByEmail('users', normaliseEmail(email)));
const count = (app) => app.countRecords('users');
const row = (app, user) => orNull(() => app.findFirstRecordByData('session_people', 'user', user.id));
/** Someone without a row (an account from before this folder was added) has the last role. */
const roleOf = (app, user) => row(app, user)?.getString('role') || settings().roles[settings().roles.length - 1];
const shape = (app, user) => user && ({ id: user.id, email: user.email(), name: user.getString('name'), role: roleOf(app, user), lacks: lacks(app, user) });
/** What an account still lacks, in words for whoever manages people, or ''. Only a link from them confirms an address: an app may
 *  let people choose a password in another way, which shows nothing about whose address it is. */
const lacks = (app, user) => (user.verified() ? '' : row(app, user)?.getBool('waiting') ? 'No password yet' : 'Address not confirmed');
const list = (app) => app.findRecordsByFilter('users', 'id != ""', 'created', 0, 0).map((u) => shape(app, u));
const owners = (app) => app.countRecords('session_people', $dbx.hashExp({ role: settings().roles[0] }));

function assertRole(role) {
  if (!settings().roles.includes(role)) throw new Problem(`The role must be one of: ${settings().roles.join(', ')}.`);
}
function giveRole(tx, user, role, extra = {}) {
  assertRole(role);
  const was = row(tx, user);
  const [ownerRole] = settings().roles;
  if (was?.getString('role') === ownerRole && role !== ownerRole && owners(tx) < 2) throw new Problem(`There must be at least one ${ownerRole}.`);
  const record = was ?? new Record(tx.findCollectionByNameOrId('session_people'), { user: user.id });
  record.set('role', role);
  for (const [k, v] of Object.entries(extra)) record.set(k, v);
  tx.save(record);
}

function insert(tx, { email, name = '', role, password = null, sample = false }) {
  email = normaliseEmail(email);
  assertEmail(email);
  assertRole(role);
  if (byEmail(tx, email)) throw new Problem('That email address already has an account.', { status: 409 });
  const user = new Record(tx.findCollectionByNameOrId('users'));
  user.setEmail(email);
  if (user.collection().fields.getByName('name')) user.set('name', String(name ?? '').trim().slice(0, 100));
  // "Verified" here means that they set a password with a link from whoever manages people: nobody but them has had it.
  user.setVerified(Boolean(password) || sample);
  if (password) user.setPassword(password); else user.setRandomPassword();
  try { tx.save(user); } catch (err) {
    console.log('Could not add an account:', err);
    throw new Problem('Enter an email address.', { field: 'email' });
  }
  giveRole(tx, user, role, { sample, waiting: !password && !sample });
  return user;
}

/** Add someone. They can't sign in until they set a password with a link. */
const add = (app, person) => atomic(app, (tx) => insert(tx, { role: settings().roles[settings().roles.length - 1], ...person, password: null, sample: false }));
/** The first owner, only while there are no accounts at all; null if someone got there first. */
const addFirstOwner = (app, { email, password }) => atomic(app, (tx) => (count(tx) ? null : insert(tx, { email, password, role: settings().roles[0] })));
const setRole = (app, user, role) => atomic(app, (tx) => giveRole(tx, user, role));
function remove(app, user) {
  atomic(app, (tx) => {
    if (roleOf(tx, user) === settings().roles[0] && owners(tx) < 2) throw new Problem(`There must be at least one ${settings().roles[0]}.`);
    tx.delete(tx.findRecordById('users', user.id)); // what points at them goes too
  });
}

/** Check a password. With no account it does the same work and says no. */
function checkPassword(app, user, password) {
  password = tidyPassword(password);
  if (!user) {
    new Record(app.findCachedCollectionByNameOrId('users')).setPassword(password.slice(0, 20));
    return false;
  }
  return user.validatePassword(password);
}
/** Store a new password. Every sign-in and link made earlier stops working. */
function setPassword(tx, user, password) {
  user.setPassword(password);
  tx.save(user);
  const person = row(tx, user);
  if (person?.getBool('waiting')) { person.set('waiting', false); tx.save(person); }
  for (const link of tx.findRecordsByFilter('session_links', 'user = {:user}', '', 0, 0, { user: user.id })) tx.delete(link);
}
/** End all of someone's sign-ins. */
function endSignIns(app, user) { user.refreshTokenKey(); app.save(user); }

/** A one-time link to set or reset a password: a week for someone new, a day for a reset. It replaces any earlier one. */
function passwordLink(app, user) {
  const token = $security.randomString(43); // 256 random bits: a plain hash of it is safe to store
  const until = Date.now() + (user.verified() ? 24 : 7 * 24) * HOUR;
  atomic(app, (tx) => {
    for (const old of tx.findRecordsByFilter('session_links', 'user = {:user} || expires <= {:now}', '', 0, 0, { user: user.id, now: stamp(Date.now()) })) tx.delete(old);
    tx.save(new Record(tx.findCollectionByNameOrId('session_links'), { user: user.id, hash: $security.sha256(token), expires: stamp(until) }));
  });
  return { url: `${settings().site.origin}/auth/set-password?token=${token}`, until: stamp(until).slice(0, 16) };
}
const linkRow = (app, token) => orNull(() => app.findFirstRecordByFilter('session_links', 'hash = {:hash} && expires > {:now}', { hash: $security.sha256(String(token ?? '')), now: stamp(Date.now()) }));
/** Whose link this is, or null. Looking doesn't use it up: message previews open links too. */
const linkPerson = (app, token) => { const link = linkRow(app, token); return link && find(app, link.getString('user')); };
/** Use a link up and store the password, as one step. Null if it was already used, replaced or has expired. */
const redeemLink = (app, token, password) => atomic(app, (tx) => {
  const user = linkPerson(tx, token);
  if (user) { user.setVerified(true); setPassword(tx, user, password); } // removes the link
  return user;
});

/** Tie an outside sign-in to an account for good. False if either is already tied to something else. */
const bindIdentity = (app, user, issuer, subject) => atomic(app, (tx) => {
  const known = (filter) => orNull(() => tx.findFirstRecordByFilter('session_identities', filter, { issuer, subject, user: user.id }));
  if (known('issuer = {:issuer} && subject = {:subject} && user = {:user}')) return true;
  if (known('issuer = {:issuer} && (subject = {:subject} || user = {:user})')) return false;
  tx.save(new Record(tx.findCollectionByNameOrId('session_identities'), { issuer, subject, user: user.id }));
  return true;
});

/** Make the sample account and mark the database as sample data. Only for a database without accounts. */
const createSample = (app, { email = 'sample@example.com', name = 'Sample' } = {}) => atomic(app, (tx) => {
  if (count(tx)) throw new Problem('This database already has accounts, so it can’t be used for sample data.');
  return insert(tx, { email, name, role: settings().roles[0], sample: true });
});
/** The sample account, only if the database was made for sample data and nobody real has joined it. */
function sample(app) {
  const mark = orNull(() => app.findFirstRecordByData('session_people', 'sample', true));
  return mark && count(app) === 1 ? find(app, mark.getString('user')) : null;
}

module.exports = {
  MIN_LENGTH, MAX_LENGTH, normaliseEmail, assertEmail, chosenPassword, tooLong, find, byEmail, count, shape, list, owners, roleOf, add, addFirstOwner, setRole, remove,
  checkPassword, setPassword, endSignIns, passwordLink, linkPerson, redeemLink, bindIdentity, createSample, sample,
};

# Sign-in for small self-hosted PocketBase apps

Email and password accounts with roles, first-owner setup, one-time password links and optional OpenID Connect, as PocketBase JavaScript hooks. The sign-in is a cookie that the server sets and no script can read, so a phone's Home Screen app stays signed in, and the page uses the PocketBase SDK without ever holding a token. No dependencies. Written for and tested with PocketBase 0.40.6. MIT licence.

## Use

1. Put this folder in your hooks folder as `session/` (a link works).
2. Next to it, in any `*.pb.js` file:

   ```js
   require(`${__hooks}/session/hook.js`);
   ```
3. Next to that, `session.config.js`:

   ```js
   module.exports = {
     appName: 'My app',
     cookieName: 'myapp_session', // different for each app: apps on localhost share cookies
   };
   ```
4. Start PocketBase with `--hooksWatch=false --automigrate=false --dev=false`. In dev mode, which it chooses by itself when it runs from the temporary folder, it prints every query.
5. In the page:

   ```js
   import PocketBase from 'pocketbase';
   import { who, goToSignIn, signOut } from './session/browser.js';

   const pb = new PocketBase(location.origin); // never sign in with it: its authStore stays empty
   const me = await who(); // { id, email, name, role, demo, label, offline } or null
   if (!me) goToSignIn();
   ```

   Use `me.id` where you used `pb.authStore.record.id`. Records, files, realtime and batch requests work as usual. A 401 at any time means the sign-in has ended.

A service worker must leave `/api/`, `/auth/` and `/_/` alone, and never cache a redirected page.

On a development server, proxy both `/api` and `/auth`, and set `PUBLIC_URL` to the address in the browser.

### Options in `session.config.js`

| | |
|---|---|
| `tagline`, `icon`, `touchIcon`, `manifest` | For the pages. The paths are on your site and need no sign-in |
| `theme: { light, dark }` | Each with any of `bg`, `card`, `ink`, `muted`, `line`, `accent`, `on-accent`, `error`, `error-bg` and `heading-font`. Missing values are neutral. With only one of the two, the pages keep that look whatever the device prefers. The heading font must be on the device already |
| `roles` | Default `['owner', 'member']`. The first manages people, the last is the default |
| `accountPage` | Default true. False removes `/auth/account` and `/auth/people`, for an app with one user. `'app'` for an app that [shows them itself](#in-the-app-instead): opened in a browser, they lead to `home` |
| `accountFrom` | Where the link to `/auth/account` is in your app, such as `/#/settings`: the back arrow leads there. Without it, the page has a cross that leads to `home` |
| `accountRows` | `({ user, who }) => [{ title, value, href }]`: your own rows on the account page |
| `removeNote` | What else goes when a person is removed, as a sentence. Default "Everything they have here is deleted too." |
| `home` | Default `/`: where a sign-in leads |
| `requireSignIn` | Default true: the API answers 401 to anyone not signed in, rather than treating them as a guest and returning empty lists. False if your app has public records |
| `usersRules` | `{ listRule, viewRule, updateRule }` for `users`. By default people see only themselves and change nothing |
| `limits` | `{ perAccount: 10, perAddress: 30, windowSeconds: 900 }` |
| `rateLimits` | Replaces the rules for PocketBase's own limits (see `lib/start.js`) |
| `backups` | `{ cron: '0 3 * * *', keep: 3 }`: PocketBase's own, in `<data>/backups` |
| `sessionDays` | Default 90 |

### In your own hooks

`e.auth` is the signed-in person, as always. The rest is in modules, to load inside a handler:

```js
const people = require(`${__hooks}/session/lib/people.js`);
people.roleOf($app, e.auth);          // 'owner'
people.add($app, { email, name, role });   // an account without a password
people.passwordLink($app, user);      // { url, until }
people.createSample($app);            // for a sample-data command; call start.js's prepare($app) first
```

### Account screens

Link to `/auth/account`. It shows who is signed in, Change password, People (for the first role only), your own rows and Sign out. Each screen has its own address, so the back button works: `/auth/account`, `/auth/account/password`, `/auth/people`, `/auth/people/add`, `/auth/people/<id>` and `/auth/people/<id>/remove`. Forms post to the same addresses, and to `/auth/people/<id>/role` and `/auth/people/<id>/link`.

A row on the account page, in `session.config.js`:

```js
accountRows: ({ user }) => [{ title: 'Connected agents', value: $app.countRecords('agents', $dbx.hashExp({ user: user.id })), href: '/auth/agents' }],
```

and the screen it opens. The routes go in a `*.pb.js` file, and the rest in a module:

```js
routerAdd('GET', '/auth/agents', (e) => require(`${__hooks}/agents.js`).screen(e));
routerAdd('POST', '/auth/agents', (e) => require(`${__hooks}/agents.js`).screen(e), $apis.bodyLimit(10000));

// agents.js
const { accountScreen, redirect, Problem } = require(`${__hooks}/session/lib/routes.js`);
exports.screen = (e) => accountScreen(e, ({ user, form, ui: { screen, group, row, codeRow } }) => {
  if (form) { disconnect(user, form('id')); return redirect('/auth/agents'); }
  return screen('Connected agents', `${group(agentsOf(user).map((a) => row({
    title: a.name, strong: true, sub: a.lastUsed,
    action: '/auth/agents', fields: { id: a.id }, button: 'Disconnect', label: `Disconnect ${a.name}`, tone: 'red',
  })))}
${group([codeRow('https://app.example.com/mcp')], { caption: 'Connect another', after: 'Add a connector with this address.' })}`, { back: { href: '/auth/account', to: 'Account' } });
});
```

- `screen(title, html, { back: { href, to }, close, note, error, status, extra })` is a whole page.
- `row({ title, sub, value, strong, tone })` is plain text. With `href` the whole row is a link, with `action` a button that posts `fields`, and with `button` too, only a small button on the right does.
- `codeRow(text)` holds an address or code to copy.

`asData` says that the app asked for data: answer with `json(status, body)`, from the same module as `redirect`.

They escape the text they are given. It asks people to sign in first, and refuses forms from other sites. `form` is null when the page is only opened. A `Problem` thrown is shown to the person.

### In the app instead

An app can show all of this itself, with `accountPage: 'app'`. `account` in `browser.js` asks the same addresses for data (`Accept: application/json`), with the same checks and limits:

```js
import { account } from './session/browser.js';

const person = me.id; // refused with 401 if someone else has signed in since, in another tab
await account('/account', { person });                    // { id, email, name, role, lacks }
await account('/account/password', { person, form: { password, 'new-password': chosen } }); // signs out everywhere else
await account('/people', { person });                     // { people: [{ id, email, name, role, lacks }] }, for the first role only, like the rest
await account(`/people/${id}`, { person });               // that person, with mayChange (the role) and mayRemove
await account(`/people/${id}/link`, { person, form: {} }); // { id, email, url, until }: a new password link, shown once
await account(`/people/${id}/role`, { person, form: { role } }); // for your own, 409 without sure: 'yes'
await account(`/people/${id}/remove`, { person, form: {} });
await account('/people/add', { person, form: { 'person-email': email, role } }); // a password link, as above
```

Whatever changes something and has nothing to show answers `{}`. What goes wrong is thrown, with a `message` for the person, the `status` and perhaps the `field`. A new password also ends the page's live updates: subscribe again after it.

## Settings

Environment variables. Empty counts as unset.

| Variable | |
|---|---|
| `PUBLIC_URL` | The one address people use, with no path. Default `http://localhost:8000`. Writes from any other are refused |
| `TRUSTED_PROXY` | How many proxies stand in front, each adding the address it saw to the end of the header. Default 0: the header is ignored. Too high a number lets visitors choose their address, and so avoid the limits |
| `TRUSTED_PROXY_HEADER` | Default `X-Forwarded-For`. For a header your proxy overwrites with one address, use that name and `TRUSTED_PROXY=1` |
| `ADMIN_UI` | 1 opens PocketBase's admin UI at `/_/` and its admin API. Off by default |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | Adds a "Continue with …" button. Callback address: `PUBLIC_URL` + `/auth/oidc/callback` |
| `DEMO` | 1 signs every visitor in to the sample account |
| `INSTANCE_LABEL` | A small label on the pages |

## Command

`pocketbase people <command>`, with the same `--dir` and `--hooksDir` as the server: `list`, `add <email> [role] [name]`, `link <email>`, `role <email> <role>`, `sign-out <email>`, `remove <email>`. Beside each person, `list` and the People screen say what they still lack: a password, or a confirmed address if your app let them choose a password without a link from the first role.

## How it behaves

- **The cookie** holds PocketBase's own token. It is HttpOnly and SameSite=Lax; with https it is also Secure and `__Host-`, so other subdomains can't set it. A hook that runs before PocketBase looks for a sign-in turns it into `e.auth`. An `Authorization` header wins, and then the cookie isn't looked at.
- **It lasts** 90 days from the last visit, renewed at most daily. The database keeps the keys, so a restart signs nobody out.
- **Signing out** clears the cookie in that browser. PocketBase keeps no list of its tokens, so a copy someone had already taken would work until it expires. A new password, or `people sign-out`, ends all of a person's sign-ins at once.
- **Writes** with the cookie need `Origin` or `Sec-Fetch-Site` to say that they come from this site.
- **Protected files** open with the cookie alone, so `<img src>` works without a file token. They are marked `private, no-cache`. Pages are `no-store, no-transform`: some proxies rewrite email addresses in pages that allow it.
- **Realtime**: PocketBase drops the sign-in of open streams when the password changes, and takes it up again when the page next subscribes.
- **Shut on every start:** sign-up, changes to `users` through the API, and all of PocketBase's own sign-in, refresh, reset, verification and email-change endpoints, which would hand tokens to the page or tell whether an account exists.
- **Passwords:** at least 12 characters and at most 70 bytes, hashed by PocketBase with bcrypt.
- **Limits:** in 15 minutes, 10 tries per account and 30 per address, held in memory (10,000 counters). Unknown accounts are counted, take as long and are answered in the same way. Someone who keeps guessing can therefore lock an account's password sign-in for as long as they keep at it; existing sign-ins and one-time links still work. PocketBase's own rate limits are on too, and see the same address. An IPv6 network (/64) counts as one address, and PocketBase's log shows it shortened.
- **Links:** a week for someone new, a day for a reset. A new link replaces the last. Opening one doesn't use it up; saving a password does, and ends that person's other sign-ins. Only hashes are stored, and links are kept out of PocketBase's log.
- **OpenID Connect:** code flow with PKCE, state and nonce, as a full-page redirect. The ID token comes straight from the provider over https, which is what vouches for it: its signature is not checked, because hooks can't. It never creates an account: the provider must confirm an email address that already has one, and the account is then tied to that person at the provider.
- **Demo mode** works only on a database marked by `createSample()`, which works only while there are no accounts. The server doesn't start with it on any other.
- **Existing accounts** keep working after this folder is added. Nobody is an owner until you say so: `people role <email> owner`.
- **Its own data** is in the collections `session_people` (roles), `session_links` and `session_identities`, made on the first start and closed to the API.

PocketBase runs a hook for as long as the request lasts, realtime included. With more than about ten people connected at once, raise `--hooksPool` (default 15).

## Tests

`node --test test/*.test.js` here, with Node 22.13 or later and nothing to install. They download the PocketBase in `pocketbase.mjs`, check it, and run against it. `PB_BIN` uses another one.

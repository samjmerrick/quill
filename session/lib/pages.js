// The sign-in and account screens: HTML forms that work without script (one small script adds the Show button on passwords).
// Every app has the same layout, and passes in its own icon, name, one-line description, colours and heading font.
// Each function returns { status, html, headers }.
const { Buffer } = require('buffer');
const { settings } = require('./settings.js');
const { MIN_LENGTH, MAX_LENGTH } = require('./people.js');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const NEUTRAL = {
  light: { bg: '#f5f5f5', card: '#ffffff', ink: '#1b1b1b', muted: '#5a5a5a', line: '#cfcfcf', accent: '#2f4b7c', 'on-accent': '#ffffff', error: '#9c3420', 'error-bg': '#b3452f1c', 'heading-font': SANS },
  dark: { bg: '#141414', card: '#1f1f1f', ink: '#ececec', muted: '#b0b0b0', line: '#3d3d3d', accent: '#a9c1ee', 'on-accent': '#14203a', error: '#f2a594', 'error-bg': '#e98b7426', 'heading-font': SANS },
};

const LAYOUT = `*{box-sizing:border-box}
body{margin:0;background:var(--auth-bg);color:var(--auth-ink);font:16px/1.45 ${SANS};-webkit-text-size-adjust:100%}
main{max-width:380px;margin:0 auto;padding:max(24px,8vh,env(safe-area-inset-top)) 18px 32px;overflow-wrap:anywhere}
h1{font-family:var(--auth-heading-font);font-weight:600;line-height:1.2}
h1{font-size:26px;margin:0 0 8px}
.brand{text-align:center;margin-bottom:24px}
.brand img{display:block;width:72px;height:72px;border-radius:17px;margin:0 auto 12px}
.brand h1{font-size:30px;line-height:1.1;margin:0}
.brand p{margin:6px 0 0}
.note,.hint{color:var(--auth-muted)}
.note{margin:0 0 18px}
.hint{font-size:14px;margin:5px 0 0}
.tag{display:block;width:fit-content;margin:0 auto 16px;padding:2px 10px;border:1px solid var(--auth-line);border-radius:99px;font-size:13px;color:var(--auth-muted)}
.field{margin-bottom:16px}
label{display:block;font-size:15px;font-weight:600;margin-bottom:5px}
.box{display:flex;background:var(--auth-card);border:1px solid var(--auth-line);border-radius:11px}
.box:focus-within{outline:3px solid var(--auth-accent);outline-offset:1px}
input{flex:1;min-width:0;width:100%;height:48px;padding:0 13px;border:0;border-radius:11px;background:none;color:inherit;font:inherit;outline:0}
.show{flex:none;min-width:56px;padding:0 13px;border:0;border-radius:11px;background:none;color:var(--auth-accent);font:600 14px/1 ${SANS};cursor:pointer}
.main{display:grid;place-items:center;width:100%;min-height:50px;margin-top:4px;padding:8px 14px;border:1px solid var(--auth-accent);border-radius:12px;background:var(--auth-accent);color:var(--auth-on-accent);font:600 16px/1.25 ${SANS};text-align:center;text-decoration:none;cursor:pointer}
.second{background:none;color:var(--auth-ink);border-color:var(--auth-line)}
.main:focus-visible,.show:focus-visible,a:focus-visible,summary:focus-visible{outline:3px solid var(--auth-accent);outline-offset:2px}
.error{background:var(--auth-error-bg);color:var(--auth-error);border-radius:10px;padding:10px 12px;margin:0 0 14px}
.under{margin-top:12px;text-align:center}
.under p{margin:0;color:var(--auth-muted)}
a,summary{color:var(--auth-accent);font-weight:500}
summary{list-style:none;padding:8px;cursor:pointer}
summary::-webkit-details-marker{display:none}
.or{text-align:center;color:var(--auth-muted);font-size:14px;margin:12px 0 8px}
.away{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%)}
main.screen{max-width:480px;padding:max(16px,env(safe-area-inset-top)) 16px 28px;line-height:1.4}
.head{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;margin-bottom:18px}
.head h1{grid-column:2;font-size:21px;text-align:center;margin:0;min-width:0}
.back,.close{width:44px;height:44px;display:grid;place-items:center;border-radius:50%}
.close{grid-column:3;color:var(--auth-ink)}
svg{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.back svg{width:24px;height:24px}
.close svg,.tick{width:20px;height:20px}
.chev{color:var(--auth-muted)}
.tick{color:var(--auth-accent)}
.me{display:flex;gap:14px;align-items:center;margin:4px 4px 20px}
.dot{flex:none;display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:var(--auth-line);background:color-mix(in srgb,var(--auth-accent) 16%,var(--auth-card));color:var(--auth-accent);font:600 20px/1 var(--auth-heading-font)}
.group{list-style:none;padding:0;margin:0 0 18px;background:var(--auth-card);border:1px solid var(--auth-line);border-radius:14px;overflow:hidden}
.row{display:flex;align-items:center;gap:12px;width:100%;min-height:54px;margin:0;padding:9px 14px;border:0;background:none;color:inherit;font:inherit;text-align:left;text-decoration:none}
.group>*+*{border-top:1px solid var(--auth-line)}
a.row,button.row,label.row{cursor:pointer}
.text{flex:1;min-width:0;overflow-wrap:anywhere}
.text b{display:block;font-weight:600}
.sub{display:block;color:var(--auth-muted);font-size:14px}
.val{flex:none;max-width:45%;color:var(--auth-muted)}
.link,.red{font-weight:600}
.link{color:var(--auth-accent)}
.red{color:var(--auth-error)}
.small{flex:none;min-height:44px;margin:-4px -8px -4px 0;padding:0 8px;border:0;border-radius:8px;background:none;font:600 16px/1.4 ${SANS};cursor:pointer}
.cap,.after,.screen .note{color:var(--auth-muted);font-size:14px}
.cap{font-family:inherit;font-weight:400;line-height:1.4;margin:0 14px 6px}
.after{margin:-10px 14px 18px}
.screen .note{margin:0 14px 18px}
.code{flex:1;min-width:0;font:14px/1.4 ui-monospace,monospace;overflow-wrap:anywhere;-webkit-user-select:all;user-select:all}
.group .field{margin:0;padding:9px 14px}
.group .field label{margin:0;color:var(--auth-muted);font-size:14px;font-weight:400}
.group .box{border:0;border-radius:0;background:none;outline:0}
.group input:not(.away){height:44px;padding:0;border-radius:0}
.group .show{min-width:44px;padding:0}
.group .hint{margin:0}
label.row .tick{visibility:hidden}
label.row :checked~.tick{visibility:visible}
.back:focus-visible,.close:focus-visible{outline:3px solid var(--auth-accent);outline-offset:-3px}
a.row:focus-visible,button.row:focus-visible,.small:focus-visible,label.row:has(:focus-visible),.group .field:focus-within{outline:3px solid var(--auth-accent);outline-offset:-3px;border-radius:14px}`;


// Without script there is no Show button at all. The field goes back to a password before sending, so browsers offer to save it.
const SCRIPT = `for (const button of document.querySelectorAll('.show')) {
  const input = document.getElementById(button.getAttribute('aria-controls'));
  const set = (visible) => {
    input.type = visible ? 'text' : 'password';
    button.textContent = visible ? 'Hide' : 'Show';
    button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  };
  set(false);
  button.hidden = false;
  button.addEventListener('click', () => set(input.type === 'password'));
  input.form.addEventListener('submit', () => set(false));
}
// Nobody is signed in: browser.js must not carry on offline as whoever was.
if (document.querySelector('form[action="/auth/sign-in"]')) try { localStorage.removeItem('session:who'); } catch {}`;
const hashOf = (text) => `'sha256-${Buffer.from($security.sha256(text), 'hex').toString('base64')}'`;

/** The colours as CSS. An app with only light or only dark values keeps that look whatever the device prefers. */
function themeCss({ light, dark } = {}) {
  const block = (base, values = {}) => Object.entries({ ...base, ...values }).map(([k, v]) => {
    if (!(k in base) || /[;{}<]/.test(v)) throw new Error(`theme: bad value for "${k}"`);
    return `--auth-${k}:${v}`;
  }).join(';');
  const day = `:root{color-scheme:light;${block(NEUTRAL.light, light)}}`;
  const night = `:root{color-scheme:dark;${block(NEUTRAL.dark, dark)}}`;
  if (light && !dark) return day;
  if (dark && !light) return night;
  return `${day}\n@media (prefers-color-scheme:dark){${night}}`;
}

function createPages() {
  const { appName, tagline, icon, touchIcon, manifest, label, theme, home, roles, oidc, accountPage = true, accountFrom, removeNote = 'Everything they have here is deleted too.' } = settings();
  const base = '/auth', oidcName = oidc?.name;
  const css = `${themeCss(theme)}\n${LAYOUT}`;
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, no-transform', // no-transform: proxies such as Cloudflare rewrite email addresses in pages
    'Content-Security-Policy': `default-src 'none'; style-src ${hashOf(css)}; script-src ${hashOf(SCRIPT)}; img-src 'self' data:; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    // A password link must not travel on in Referer. Not no-referrer: with that, browsers send "Origin: null" with our own forms.
    'Referrer-Policy': 'strict-origin',
  };
  const brand = `<div class="brand">${icon ? `\n<img src="${esc(icon)}" alt="" width="72" height="72">` : ''}
<h1>${esc(appName)}</h1>${tagline ? `\n<p class="note">${esc(tagline)}</p>` : ''}
</div>`;

  /** A whole page. `error` is only for the title here; the form shows it next to its button. */
  function page(title, body, { status = 200, error = '', note = '', extra = {} } = {}, top = `<h1>${esc(title)}</h1>`, kind = '') {
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${error ? 'Problem: ' : ''}${esc(title)} · ${esc(appName)}</title>
${icon ? `<link rel="icon" href="${esc(icon)}">\n` : ''}${touchIcon ? `<link rel="apple-touch-icon" href="${esc(touchIcon)}">\n` : ''}${manifest ? `<link rel="manifest" href="${esc(manifest)}">\n` : ''}<style>${css}</style>
</head>
<body>
<main${kind && ` class="${kind}"`}>
${label ? `<span class="tag">${esc(label)}</span>\n` : ''}${top}
${note ? `<p class="note" role="status">${esc(note)}</p>\n` : ''}${body}
</main>
<script>${SCRIPT}</script>
</body>
</html>`;
    return { status, html, headers: { ...headers, ...extra } };
  }

  const field = (id, text, attributes, { hint = '', error = '', field: at = '', show = false } = {}) => {
    const wrong = error && at === id;
    const about = [hint && `${id}-hint`, wrong && 'problem'].filter(Boolean).join(' ');
    return `<div class="field">
<label for="${id}">${esc(text)}</label>
<div class="box"><input id="${id}" name="${id}" ${attributes}${about ? ` aria-describedby="${about}"` : ''}${wrong ? ' aria-invalid="true" autofocus' : ''}>${show
    ? `<button class="show" type="button" aria-controls="${id}" hidden>Show</button>` : ''}</div>${hint ? `\n<p class="hint" id="${id}-hint">${esc(hint)}</p>` : ''}
</div>`;
  };
  const problem = (error) => (error ? `<p class="error" id="problem" role="alert">${esc(error)}</p>\n` : '');
  const email = (value, { error, field: at }) => field('email', 'Email', `type="email" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" required value="${esc(value)}"`, { error, field: at });
  // Tells a password manager whose password this is.
  const username = (value) => `<input class="away" type="email" name="email" autocomplete="username" value="${esc(value)}" readonly tabindex="-1" aria-hidden="true">`;
  const password = (id, text, options) => field(id, text, `type="password" autocomplete="current-password" maxlength="${MAX_LENGTH}" required`, { ...options, show: true });
  const newPassword = (text, options) => field('new-password', text, `type="password" autocomplete="new-password" minlength="${MIN_LENGTH}" maxlength="${MAX_LENGTH}" required`,
    { hint: `At least ${MIN_LENGTH} characters`, ...options, show: true });
  const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
  const form = (action, inside, button, { second = false, error = '' } = {}) => `<form method="post" action="${base}/${action}">
${inside}
${problem(error)}<button class="main${second ? ' second' : ''}" type="submit">${esc(button)}</button>
</form>`;

  // ---- the account screens, and what an app needs to make more like them ----
  const icon24 = (path, name) => `<svg class="${name}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  const CHEVRON = icon24('m9 6 6 6-6 6', 'chev'), TICK = icon24('m5 12 5 5 9-10', 'tick');
  const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  /**
   * A screen with a centred title. back: { href, to } is the screen before it and its name; close is where a cross leads.
   * `body` is HTML; the building blocks below escape the text they are given.
   */
  function screen(title, body, { back, close, inForm = false, ...options } = {}) {
    const top = `<header class="head">${back ? `<a class="back" href="${esc(back.href)}" aria-label="Back to ${esc(back.to)}">${icon24('m15 6-6 6 6 6', '')}</a>` : ''}<h1>${esc(title)}</h1>${
      close ? `<a class="close" href="${esc(close)}" aria-label="Close">${icon24('M6 6l12 12M18 6 6 18', '')}</a>` : ''}</header>`;
    return page(title, `${inForm ? '' : problem(options.error)}${body}`, options, top, 'screen');
  }
  /** Rows in one box, with an optional heading above and a line of help below. */
  const group = (rows, { caption = '', after = '' } = {}) => `${caption ? `<h2 class="cap">${esc(caption)}</h2>\n` : ''}<ul class="group" role="list">
${rows.map((r) => `<li>${r}</li>`).join('\n')}
</ul>${after ? `\n<p class="after">${esc(after)}</p>` : ''}`;
  /**
   * One row. `strong` makes the title bold, for a name; `tone` is 'link' or 'red'; `value` is short and sits on the right.
   *   href              the whole row is a link, with an arrow unless `arrow` is false
   *   action            the whole row is a button that posts `fields` there
   *   action, button    only the small button on the right does; `label` is its full name for screen readers
   */
  function row({ title, sub = '', value = '', strong = false, tone = '', href, arrow = true, action, fields = {}, button, label: spoken }) {
    const text = `<span class="text${tone && !button ? ` ${tone}` : ''}">${strong ? `<b>${esc(title)}</b>` : esc(title)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span>${value === '' ? '' : `<span class="val">${esc(value)}</span>`}`;
    const inputs = Object.entries(fields).map(([k, v]) => hidden(k, v)).join('');
    if (href) return `<a class="row" href="${esc(href)}">${text}${arrow ? CHEVRON : ''}</a>`;
    if (button) return `<form class="row" method="post" action="${esc(action)}">${inputs}${text}<button class="small ${tone}" type="submit"${spoken ? ` aria-label="${esc(spoken)}"` : ''}>${esc(button)}</button></form>`;
    if (action) return `<form method="post" action="${esc(action)}">${inputs}<button class="row" type="submit">${text}</button></form>`;
    return `<div class="row">${text}</div>`;
  }
  /** A row with an address or code to copy: one press selects all of it. */
  const codeRow = (text) => `<div class="row"><span class="code">${esc(text)}</span></div>`;

  const nameOf = (p) => p.name || p.email;
  const me = (p, sub) => `<div class="me"><span class="dot" aria-hidden="true">${esc([...nameOf(p)][0].toUpperCase())}</span><div class="text"><b>${esc(nameOf(p))}</b>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</div></div>`;
  const dots = (...parts) => parts.filter(Boolean).join(' · ');
  const ACCOUNT = { href: `${base}/account`, to: 'Account' }, PEOPLE = { href: `${base}/people`, to: 'People' };
  const personAt = (p) => ({ href: `${base}/people/${p.id}`, to: nameOf(p) });
  const fieldGroup = (...fields) => `<div class="group">\n${fields.join('\n')}\n</div>`;

  return {
    parts: { esc, page, form, field, hidden, username, newPassword }, // for an app's own pages in the same look
    message: (title, text, options = {}) => page(title, `${problem(options.error)}<p>${esc(text)}</p>\n<p><a href="${esc(home)}">Continue to ${esc(appName)}</a></p>`, options),

    signIn: ({ emailValue = '', next = home, demo = false } = {}, options = {}) => page('Sign in', `${form('sign-in', `${hidden('next', next)}
${email(emailValue, options)}
${password('password', 'Password', options)}`, 'Sign in', options)}
<details class="under"><summary>Forgotten your password?</summary><p>${accountPage ? `Ask the ${esc(roles[0])} for a new link.` : 'Make a new link on the server. The README says how.'}</p></details>
${oidcName ? `<p class="or">or</p>\n<a class="main second" href="${base}/oidc/start?next=${esc(encodeURIComponent(next))}">Continue with ${esc(oidcName)}</a>` : ''}
${demo ? `<p class="under"><a href="${esc(home)}">Open the demo</a></p>` : ''}`, options, brand),

    setup: ({ code = '', emailValue = '' } = {}, options = {}) => page(`Set up ${appName}`, `<p class="note">Make the ${esc(roles[0])}’s account.${accountPage ? ' You can add other people afterwards.' : ''}</p>
${form('setup', `${field('code', 'Setup code', `type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="40" required value="${esc(code)}"`, { ...options, hint: 'From the server’s log' })}
${email(emailValue, options)}
${newPassword('Choose a password', options)}`, 'Create account', options)}`, options),

    setPassword: ({ token, account }, options = {}) => page('Choose a password', `<p class="note">For ${esc(account.email)}. This link works once.</p>
${form('set-password', `${hidden('token', token)}
${username(account.email)}
${newPassword('New password', options)}`, 'Save and sign in', options)}`, options),

    ui: { screen, group, row, codeRow },

    /** people: how many there are, for the one who manages them. rows: the app's own, as for row(). */
    account: ({ who, people, rows = [] }, options = {}) => screen('Account', `${me(who, dots(who.name && who.email, capital(who.role)))}
${group([
    row({ title: 'Change password', href: `${base}/account/password` }),
    ...(people === undefined ? [] : [row({ title: 'People', value: people, href: PEOPLE.href })]),
    ...rows.map(row),
  ])}
${group([row({ title: 'Sign out', tone: 'red', action: `${base}/sign-out` })])}`, { ...(accountFrom ? { back: { href: accountFrom, to: appName } } : { close: home }), ...options }),

    changePassword: ({ who }, options = {}) => screen('Change password', form('account/password', `${username(who.email)}
${fieldGroup(password('password', 'Current password', options), newPassword('New password', options))}
<p class="after">This signs you out everywhere else.</p>`, 'Change password', options), { back: ACCOUNT, inForm: true, ...options }),

    people: ({ people }, options = {}) => screen('People', `${group(people.map((p) => row({
    title: nameOf(p), strong: true, sub: p.lacks || (p.name && p.email), value: capital(p.role), href: personAt(p).href,
  })))}
${group([row({ title: 'Add a person', tone: 'link', href: `${base}/people/add` })])}`, { back: ACCOUNT, ...options }),

    addPerson: ({ emailValue = '', name = '', role = roles[roles.length - 1] } = {}, options = {}) => screen('Add a person', form('people/add', `${fieldGroup(
    field('person-email', 'Email', `type="email" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254" required value="${esc(emailValue)}"`, options),
    field('person-name', 'Name (optional)', `type="text" autocomplete="off" maxlength="100" value="${esc(name)}"`, options))}
<h2 class="cap" id="role">Role</h2>
<div class="group" role="radiogroup" aria-labelledby="role">
${roles.map((r) => `<label class="row"><input class="away" type="radio" name="role" value="${esc(r)}"${r === role ? ' checked' : ''}><span class="text">${esc(capital(r))}</span>${TICK}</label>`).join('\n')}
</div>
<p class="after">Next you get a link to send them, where they choose a password.</p>`, 'Add', options), { back: PEOPLE, inForm: true, ...options }),

    /** mayChange: whether their role can be changed; mayRemove: whether they can be removed. */
    person: ({ person, mayChange, mayRemove }, options = {}) => screen(nameOf(person), `${me(person, dots(person.name && person.email, !mayChange && capital(person.role), person.lacks))}
${mayChange ? `<h2 class="cap" id="role">Role</h2>
<form class="group" method="post" action="${personAt(person).href}/role" role="group" aria-labelledby="role">
${roles.map((r) => `<button class="row" type="submit" name="role" value="${esc(r)}" aria-pressed="${r === person.role}"><span class="text">${r === person.role ? `<b>${esc(capital(r))}</b>` : esc(capital(r))}</span>${r === person.role ? TICK : ''}</button>`).join('\n')}
</form>
` : ''}${group([row({ title: 'Make a new password link', tone: 'link', action: `${personAt(person).href}/link` })])}
${mayRemove ? group([row({ title: `Remove ${nameOf(person)}`, tone: 'red', href: `${personAt(person).href}/remove`, arrow: false })]) : ''}`, { back: PEOPLE, ...options }),

    confirmRemove: (person) => screen(`Remove ${nameOf(person)}?`, `<p class="note">They will be signed out and can’t sign in again. ${esc(removeNote)}</p>
${group([row({ title: `Remove ${nameOf(person)}`, tone: 'red', action: `${personAt(person).href}/remove` })])}
${group([row({ title: 'Cancel', tone: 'link', href: personAt(person).href, arrow: false })])}`, { back: personAt(person) }),

    confirmOwnRole: (person, role) => screen('Change your own role?', `<p class="note">Your role would be ${esc(role)}, and you could no longer manage people. Only another ${esc(roles[0])} can change it back.</p>
${group([row({ title: `Change to ${role}`, tone: 'red', action: `${personAt(person).href}/role`, fields: { role, sure: 'yes' } })])}
${group([row({ title: 'Cancel', tone: 'link', href: personAt(person).href, arrow: false })])}`, { back: personAt(person) }),

    link: ({ account, url, until, added = false }) => screen('Password link', `<p class="note">Send this link to ${esc(account.email)}. They choose a password there.</p>
${group([codeRow(url)], { after: `It works once, until ${until} UTC, and won’t be shown again.` })}`, { back: added ? PEOPLE : personAt(account) }),

    /** Something on an account screen that can't be done. */
    refused: (options, atPeople) => screen('That didn’t work', '', { back: atPeople ? PEOPLE : ACCOUNT, ...options }),
  };
}

let pages = null;
module.exports = { pages: () => (pages ??= createPages()) };

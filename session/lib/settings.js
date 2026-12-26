// The app's own choices (session.config.js, next to the app's hooks) and the server's settings (environment variables).
// Empty values count as unset, as Compose passes them.
const { isLoopback, parseOrigin } = require('./util.js');

const DAY = 86400;
const get = (name) => $os.getenv(name).trim() || undefined;
function flag(name) {
  const v = (get(name) ?? '0').toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['0', 'false', 'no', 'off'].includes(v)) return false;
  throw new Error(`${name} must be 1 or 0`);
}

function read() {
  const app = require(`${__hooks}/session.config.js`);
  if (!app.appName) throw new Error('session.config.js: appName is missing');
  if (!/^[a-z0-9_-]+$/i.test(app.cookieName ?? '')) throw new Error('session.config.js: cookieName must be letters, digits, - or _');

  const publicUrl = get('PUBLIC_URL') ?? 'http://localhost:8000';
  const site = parseOrigin(publicUrl);
  if (!site) throw new Error(`PUBLIC_URL must be just an origin, such as https://app.example.com (got ${publicUrl})`);

  const proxies = (get('TRUSTED_PROXY') ?? '0').toLowerCase();
  const hops = { true: 1, false: 0 }[proxies] ?? Number(proxies);
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) throw new Error('TRUSTED_PROXY must be the number of proxies in front of the app');

  const oidc = { issuer: get('OIDC_ISSUER'), clientId: get('OIDC_CLIENT_ID'), clientSecret: get('OIDC_CLIENT_SECRET'), name: get('OIDC_NAME') ?? 'single sign-on' };
  if (!oidc.issuer !== !oidc.clientId) throw new Error('OIDC_ISSUER and OIDC_CLIENT_ID must be set together');
  if (!oidc.issuer && oidc.clientSecret) throw new Error('OIDC_CLIENT_SECRET is set without OIDC_ISSUER');

  const secure = site.protocol === 'https';
  // __Host- stops a neighbouring subdomain from planting a cookie here. It needs https.
  const cookie = `${secure ? '__Host-' : ''}${app.cookieName}`;
  return {
    roles: ['owner', 'member'], home: '/', tagline: '', requireSignIn: true, sessionDays: 90, usersRules: {}, ...app,
    limits: { perAccount: 10, perAddress: 30, windowSeconds: 15 * 60, ...app.limits },
    site, secure, cookie, flowCookie: `${cookie}_oidc`,
    unprotected: !secure && !isLoopback(site.host),
    proxies: hops, proxyHeader: get('TRUSTED_PROXY_HEADER') ?? 'X-Forwarded-For',
    oidc: oidc.issuer ? oidc : null,
    demo: flag('DEMO'), adminUi: flag('ADMIN_UI'), label: get('INSTANCE_LABEL') ?? '',
  };
}

let settings = null;
module.exports = { DAY, settings: () => (settings ??= read()) };

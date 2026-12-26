/** A problem whose message is meant for the person using the app. `field` names the input to fix, if there is one. */
class Problem {
  constructor(message, { status = 400, headers = {}, field } = {}) { Object.assign(this, { message, status, headers, field, problem: true }); }
}

/** Run something PocketBase answers with an error when there is nothing to find. */
const orNull = (fn) => { try { return fn() ?? null; } catch { return null; } };

/** PocketBase turns what is thrown inside a transaction into its own errors, so carry a Problem around it. */
function atomic(app, fn) {
  let out, problem = null;
  try { app.runInTransaction((tx) => { try { out = fn(tx); } catch (e) { problem = e; throw e; } }); } catch (e) { throw problem ?? e; }
  return out;
}

const isLoopback = (host) => host === 'localhost' || host === '[::1]' || /^127(\.\d{1,3}){3}$/.test(host);

/** The parts of an address such as https://app.example.com:8443, or null. This runtime has no URL class. */
function parseOrigin(text) {
  const m = /^(https?):\/\/(\[[0-9a-f:.]+\]|[a-z0-9._-]+)(?::(\d{1,5}))?\/?$/i.exec(text ?? '');
  if (!m) return null;
  const protocol = m[1].toLowerCase(), host = m[2].toLowerCase();
  const port = m[3] && Number(m[3]) !== (protocol === 'https' ? 443 : 80) ? String(Number(m[3])) : '';
  return { protocol, host, port, origin: `${protocol}://${host}${port && `:${port}`}` };
}

/** The value sent for a cookie, or null. */
function cookieValue(e, name) {
  for (const part of e.request.header.values('Cookie').join(';').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

module.exports = { Problem, orNull, atomic, isLoopback, parseOrigin, cookieValue };

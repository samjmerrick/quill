// What Quill's own server may ask (server/agents.ts, server/sample-data.ts). Anything about a person goes by the
// sign-in cookie or the agent's token sent along, so the server can't act for someone who isn't there.
const agents = require('./agents.js');
const { identify } = require('../session/lib/request.js');
const people = require('../session/lib/people.js');

function answer(e, name, b) {
  const app = e.app;
  const me = () => { const p = identify(e, { renew: true }); if (!p) throw new UnauthorizedError('Sign in first.'); return p; };
  switch (name) {
    case 'me': { const p = identify(e, { renew: true }); return p && { id: p.id, email: p.email() }; }
    case 'register': return agents.register(app, b.name, b.redirect_uris);
    case 'client': return agents.client(app, b.id);
    case 'approve': return agents.approve(app, me(), b);
    case 'token': return agents.token(app, b);
    case 'act': return agents.act(app, b.access_token);
    case 'sample': // for server/sample-data.ts, on a database with no accounts yet
      try { return { token: people.createSample(app, { email: 'sample@example.com', name: 'Sample' }).newStaticAuthToken(3600 * 1e9) }; } catch (err) { throw new BadRequestError(err.message); }
    default: throw new NotFoundError();
  }
}
module.exports = { answer };

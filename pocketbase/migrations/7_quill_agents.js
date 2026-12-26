/// <reference path="../pb_data/types.d.ts" />
// Agents people have connected over MCP (pocketbase/hooks/lib/agents.js), and links that bring in someone invited to a
// workspace (hooks/lib/invitations.js). None has a rule, so nobody reads or writes them through the API, whoever they are: only Quill's
// own hooks do. Codes, tokens and links are kept only as hashes. Times are milliseconds.
//
// Everything of a person's goes with their account, and a link with its invitation.
migrate(
  (app) => {
    const text = (name, max, required = false) => ({ type: 'text', name, max, required });
    const time = (name) => ({ type: 'number', name, onlyInt: true, min: 0 });
    const relation = (name, to, required = true) => ({ type: 'relation', name, collectionId: app.findCollectionByNameOrId(to).id, required, maxSelect: 1, cascadeDelete: true });
    const add = (name, fields, indexes) => app.save(new Collection({ type: 'base', name, listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null, fields, indexes }));

    // An app that may ask to connect. Anything can register, so one that never leads to a connection is dropped.
    add('quill_agent_clients', [text('name', 100, true), { type: 'json', name: 'redirect_uris', maxSize: 10000 }, time('made'), time('connected')], [
      'CREATE INDEX idx_quill_agent_clients_waiting ON quill_agent_clients (connected, made)',
    ]);
    // A connection. `mark` follows the person's password: once that changes, the connection is over.
    add('quill_agent_grants', [
      relation('client', 'quill_agent_clients'), relation('user', 'users'), text('mark', 100, true), text('redirect_uri', 500, true),
      text('access', 100), time('access_until'), text('refresh', 100), text('previous', 100), time('rotated'),
      time('made'), time('used'), time('until'),
    ], [
      'CREATE INDEX idx_quill_agent_grants_access ON quill_agent_grants (access)',
      'CREATE INDEX idx_quill_agent_grants_refresh ON quill_agent_grants (refresh)',
      'CREATE INDEX idx_quill_agent_grants_user ON quill_agent_grants (user)',
      'CREATE INDEX idx_quill_agent_grants_client ON quill_agent_grants (client)',
    ]);
    // Refresh tokens that were replaced: seeing one again means someone has a copy.
    add('quill_agent_retired', [text('hash', 100, true), relation('grant', 'quill_agent_grants')], [
      'CREATE UNIQUE INDEX idx_quill_agent_retired_hash ON quill_agent_retired (hash)',
      'CREATE INDEX idx_quill_agent_retired_grant ON quill_agent_retired (grant)',
    ]);
    add('quill_agent_codes', [
      text('hash', 100, true), relation('client', 'quill_agent_clients'), relation('user', 'users'), text('mark', 100, true), text('redirect_uri', 500, true),
      text('challenge', 100, true), time('until'), { type: 'bool', name: 'used' }, relation('grant', 'quill_agent_grants', false),
    ], [
      'CREATE UNIQUE INDEX idx_quill_agent_codes_hash ON quill_agent_codes (hash)',
      'CREATE INDEX idx_quill_agent_codes_grant ON quill_agent_codes (grant)',
    ]);

    add('quill_invite_links', [text('hash', 100, true), relation('member', 'quill_members'), time('until')], [
      'CREATE UNIQUE INDEX idx_quill_invite_links_hash ON quill_invite_links (hash)',
      'CREATE UNIQUE INDEX idx_quill_invite_links_member ON quill_invite_links (member)',
    ]);
  },
  (app) => {
    for (const name of ['quill_invite_links', 'quill_agent_codes', 'quill_agent_retired', 'quill_agent_grants', 'quill_agent_clients']) app.delete(app.findCollectionByNameOrId(name));
  },
);

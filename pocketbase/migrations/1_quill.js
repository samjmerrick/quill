/// <reference path="../pb_data/types.d.ts" />
// Quill's data. The apps platform copies this to pb_migrations/quill_1_quill.js.
// The rules are the whole permission model (the app is static and talks to PocketBase as the signed-in person):
// every record belongs to one person, and only they can see or change it. Anyone who signs in gets their own empty
// notes; nobody sees anyone else's.
//
// Notes are Yjs documents (src/lib/sync.ts). Each has a key: "tree" for the folders and note list, or a note's id.
// - quill_updates: changes as devices make them, appended and never edited. Every device listens to these live.
// - quill_docs: one per key, the changes so far merged into one `state`, written by any device that has seen them,
//   which then deletes the updates it merged. `markdown` and `title` are a readable copy for agents and backups.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    const own = '@request.auth.id != "" && owner = @request.auth.id';
    const create = '@request.auth.id != "" && @request.body.owner = @request.auth.id';
    const text = (name, max, required = false, pattern = '') => ({ type: 'text', name, max, required, pattern });
    const owner = { type: 'relation', name: 'owner', collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true };
    const key = text('key', 64, true, '^[A-Za-z0-9_-]+$');

    app.save(new Collection({
      type: 'base',
      name: 'quill_docs',
      listRule: own, viewRule: own, createRule: create, deleteRule: own,
      updateRule: `${own} && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)`,
      fields: [
        owner, key,
        text('state', 20000000),
        text('title', 500),
        text('markdown', 5000000),
        { type: 'autodate', name: 'created', onCreate: true },
        { type: 'autodate', name: 'updated', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_quill_docs_key ON quill_docs (owner, key)'],
    }));

    app.save(new Collection({
      type: 'base',
      name: 'quill_updates',
      listRule: own, viewRule: own, createRule: create, deleteRule: own, updateRule: null,
      fields: [
        owner, key,
        text('data', 5000000, true),
        text('client', 40),
        { type: 'autodate', name: 'created', onCreate: true },
      ],
      indexes: [
        'CREATE INDEX idx_quill_updates_key ON quill_updates (owner, key)',
        'CREATE INDEX idx_quill_updates_created ON quill_updates (owner, created)',
      ],
    }));
  },
  (app) => {
    for (const name of ['quill_updates', 'quill_docs']) {
      try { app.delete(app.findCollectionByNameOrId(name)); } catch { /* already gone */ }
    }
  },
);

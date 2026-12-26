/// <reference path="../pb_data/types.d.ts" />
// Files in notes: images, attachments, a database's Files column and page covers (src/lib/files.ts). The apps
// platform copies this to pb_migrations/quill_3_quill_files.js.
//
// The same rule as the notes (1_quill.js): a record belongs to one person and only they can see or change it. The
// file itself is `protected`, so it can only be downloaded with a file token of a signed-in person the view rule lets
// see the record: nobody else, even with the link.
//
// A record's id is made by the device that adds the file (15 lowercase letters and digits), before it's uploaded, so
// notes can point at the file at once, offline too. Records are never edited: a file is uploaded once and deleted
// once no note uses it.
migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    const own = '@request.auth.id != "" && owner = @request.auth.id';
    const create = '@request.auth.id != "" && @request.body.owner = @request.auth.id';
    app.save(new Collection({
      type: 'base',
      name: 'quill_files',
      listRule: own, viewRule: own, createRule: create, deleteRule: own, updateRule: null,
      fields: [
        { type: 'relation', name: 'owner', collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
        { type: 'file', name: 'file', required: true, maxSelect: 1, maxSize: 20 * 1024 * 1024, protected: true },
        { type: 'text', name: 'name', max: 255 },
        { type: 'text', name: 'type', max: 255 },
        { type: 'number', name: 'size', onlyInt: true, min: 0 },
        { type: 'autodate', name: 'created', onCreate: true },
      ],
      indexes: ['CREATE INDEX idx_quill_files_owner ON quill_files (owner)'],
    }));
  },
  (app) => {
    try { app.delete(app.findCollectionByNameOrId('quill_files')); } catch { /* already gone */ }
  },
);

/// <reference path="../pb_data/types.d.ts" />
// Workspaces: notes more than one person can see and edit (src/lib/workspaces.ts).
//
// Every record of notes and files now belongs to one person or to one workspace, never both:
// - private: `owner` is the person and `workspace` is empty. Everything from before workspaces is this already, so
//   nothing is moved or rewritten, and still nobody else can see it.
// - shared: `workspace` is set and `owner` is empty, so a workspace's notes don't go when the account of whoever wrote
//   them does. The person who made the workspace and everyone who has joined it can read and write them.
//
// quill_members holds who has joined. A row without a `user` is an invitation: only a signed-in person whose verified
// address it is can put themselves on it, and until they do it shows them the workspace's name and nothing in it.
//
// Notes also need format 5 (see FORMAT in src/lib/sync.ts): a build from before workspaces asks for every record it may
// read and would merge a workspace's page tree into the person's own. Older ones show Offline until they reload, and
// what they typed waits on the device.
const OLD = '@request.headers.x_quill_format = "4"';
const NEW = '@request.headers.x_quill_format = "5"';
const SIGNED_IN = '@request.auth.id != ""';
const NOTES = ['quill_docs', 'quill_updates'];
const FILES = 'quill_files';

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId('users');
    const text = (name, max, required = false, pattern = '') => ({ type: 'text', name, max, required, pattern });
    const relation = (name, to, cascadeDelete, required = false) => ({ type: 'relation', name, collectionId: to.id, required, maxSelect: 1, cascadeDelete });
    const times = [{ type: 'autodate', name: 'created', onCreate: true }, { type: 'autodate', name: 'updated', onCreate: true, onUpdate: true }];

    // Without rules until quill_members, which they name, exists.
    const workspaces = new Collection({
      type: 'base',
      name: 'quill_workspaces',
      fields: [
        text('name', 100, true),
        relation('owner', users, false), // the account deleted: the workspace stays, for the others in it
        text('owner_email', 255), // so the others see whose it is: they can't read the person's account
        ...times,
      ],
      indexes: ['CREATE INDEX idx_quill_workspaces_owner ON quill_workspaces (owner)'],
    });
    app.save(workspaces);

    const invited = '@request.auth.verified = true && user = "" && email = @request.auth.email:lower';
    app.save(new Collection({
      type: 'base',
      name: 'quill_members',
      fields: [
        relation('workspace', workspaces, true, true),
        text('email', 255, true, '^[^\\sA-Z]+@[^\\sA-Z]+$'), // lower case, to be compared
        relation('user', users, true),
        ...times,
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_quill_members_email ON quill_members (workspace, email)',
        'CREATE INDEX idx_quill_members_user ON quill_members (user)',
      ],
    }));
    const members = app.findCollectionByNameOrId('quill_members');
    members.listRule = members.viewRule = `${SIGNED_IN} && (user = @request.auth.id || workspace.owner = @request.auth.id || workspace.quill_members_via_workspace.user ?= @request.auth.id || (${invited}))`;
    members.createRule = `${SIGNED_IN} && workspace.owner = @request.auth.id && user = ""`;
    members.updateRule = `${SIGNED_IN} && ${invited} && @request.body.user = @request.auth.id && @request.body.workspace:changed = false && @request.body.email:changed = false`;
    members.deleteRule = `${SIGNED_IN} && (user = @request.auth.id || workspace.owner = @request.auth.id || (${invited}))`;
    app.save(members);

    const via = 'quill_members_via_workspace';
    workspaces.listRule = workspaces.viewRule = `${SIGNED_IN} && (owner = @request.auth.id || ${via}.user ?= @request.auth.id || (@request.auth.verified = true && ${via}.email ?= @request.auth.email:lower))`;
    // A verified address, so an invitation says truly who it's from.
    workspaces.createRule = `${SIGNED_IN} && @request.auth.verified = true && owner = @request.auth.id && owner_email = @request.auth.email`;
    workspaces.updateRule = `${SIGNED_IN} && owner = @request.auth.id && @request.body.owner:changed = false && @request.body.owner_email:changed = false`;
    workspaces.deleteRule = `${SIGNED_IN} && owner = @request.auth.id`;
    app.save(workspaces);

    const own = 'owner = @request.auth.id && workspace = ""';
    const shared = `owner = "" && workspace != "" && (workspace.owner = @request.auth.id || workspace.${via}.user ?= @request.auth.id)`;
    const access = `${SIGNED_IN} && ((${own}) || (${shared}))`;
    for (const name of [...NOTES, FILES]) {
      const c = app.findCollectionByNameOrId(name);
      c.fields.getByName('owner').required = false; // the rules require it of private records
      c.fields.add(new RelationField({ name: 'workspace', collectionId: workspaces.id, maxSelect: 1, cascadeDelete: true }));
      const rule = name === FILES ? access : `(${access}) && ${NEW}`;
      c.listRule = c.viewRule = c.createRule = c.deleteRule = rule;
      if (name === 'quill_docs') c.updateRule = `(${access} && @request.body.owner:changed = false && @request.body.workspace:changed = false) && ${NEW}`;
      if (name === 'quill_docs') c.indexes = ['CREATE UNIQUE INDEX idx_quill_docs_key ON quill_docs (owner, workspace, key)', 'CREATE INDEX idx_quill_docs_workspace ON quill_docs (workspace)'];
      if (name === 'quill_updates') c.indexes = [...c.indexes, 'CREATE INDEX idx_quill_updates_workspace ON quill_updates (workspace, created)'];
      if (name === FILES) c.indexes = [...c.indexes, 'CREATE INDEX idx_quill_files_workspace ON quill_files (workspace)'];
      app.save(c);
    }
  },
  // Back to private notes only. Workspaces, and the notes in them, are deleted: there's nowhere to keep them.
  (app) => {
    for (const w of app.findAllRecords('quill_workspaces')) app.delete(w);
    const own = `${SIGNED_IN} && owner = @request.auth.id`;
    const create = `${SIGNED_IN} && @request.body.owner = @request.auth.id`;
    for (const name of [...NOTES, FILES]) {
      const c = app.findCollectionByNameOrId(name);
      c.fields.removeByName('workspace');
      c.fields.getByName('owner').required = true;
      const rule = (r) => (name === FILES ? r : `(${r}) && ${OLD}`);
      c.listRule = c.viewRule = c.deleteRule = rule(own);
      c.createRule = rule(create);
      if (name === 'quill_docs') c.updateRule = rule(`${own} && (@request.body.owner:isset = false || @request.body.owner = @request.auth.id)`);
      c.indexes = name === 'quill_docs'
        ? ['CREATE UNIQUE INDEX idx_quill_docs_key ON quill_docs (owner, key)']
        : c.indexes.filter((i) => !i.includes('_workspace'));
      app.save(c);
    }
    for (const name of ['quill_members', 'quill_workspaces']) {
      const c = app.findCollectionByNameOrId(name);
      c.listRule = c.viewRule = c.createRule = c.updateRule = c.deleteRule = null;
      app.save(c);
    }
    app.delete(app.findCollectionByNameOrId('quill_members'));
    app.delete(app.findCollectionByNameOrId('quill_workspaces'));
  },
);

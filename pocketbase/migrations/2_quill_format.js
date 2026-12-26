/// <reference path="../pb_data/types.d.ts" />
// Only the current format of notes may be read or written (see FORMAT in src/lib/sync.ts). An older build's editor
// deletes kinds of blocks it doesn't know when it opens a note holding them, so builds that don't send
// `X-Quill-Format: 2` (every build before the to-do, toggle, callout, columns and equation blocks) see nothing and
// can send nothing until they reload; their changes wait on the device and are sent by the new build.
// Superusers (backups, the MCP server) aren't affected: rules don't apply to them.
const FORMAT = '@request.headers.x_quill_format = "2"';
const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];

migrate(
  (app) => {
    for (const name of ['quill_docs', 'quill_updates']) {
      const c = app.findCollectionByNameOrId(name);
      for (const r of RULES) if (c[r] != null && !c[r].includes(FORMAT)) c[r] = `(${c[r]}) && ${FORMAT}`;
      app.save(c);
    }
  },
  (app) => {
    for (const name of ['quill_docs', 'quill_updates']) {
      const c = app.findCollectionByNameOrId(name);
      for (const r of RULES) if (c[r] != null && c[r].endsWith(` && ${FORMAT}`)) c[r] = c[r].slice(1, -` && ${FORMAT}`.length - 1);
      app.save(c);
    }
  },
);

/// <reference path="../pb_data/types.d.ts" />
// Format 3 (see FORMAT in src/lib/sync.ts): notes can hold images and file chips (src/lib/media.ts). A build from
// before them would delete those blocks when it opened a note holding one, so only builds that send
// `X-Quill-Format: 3` may read or write notes; older ones show Offline until they reload, and what they typed waits on
// the device. quill_files (3_quill_files.js) needs no format: older builds never touch it.
const OLD = '@request.headers.x_quill_format = "2"';
const NEW = '@request.headers.x_quill_format = "3"';
const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];

const swap = (app, from, to) => {
  for (const name of ['quill_docs', 'quill_updates']) {
    const c = app.findCollectionByNameOrId(name);
    for (const r of RULES) if (c[r] != null) c[r] = c[r].split(from).join(to);
    app.save(c);
  }
};

migrate((app) => swap(app, OLD, NEW), (app) => swap(app, NEW, OLD));

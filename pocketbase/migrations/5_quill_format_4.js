/// <reference path="../pb_data/types.d.ts" />
// Format 4 (see FORMAT in src/lib/sync.ts): whiteboards, notes of kind 'whiteboard' whose document holds a map of
// items (src/lib/whiteboard.ts) instead of text. A build from before them would open one as an empty page, add links
// to the pages on it to that hidden text, and could turn it into a database; so only builds that send
// `X-Quill-Format: 4` may read or write notes. Older ones show Offline until they reload, and what they typed waits on
// the device.
const OLD = '@request.headers.x_quill_format = "3"';
const NEW = '@request.headers.x_quill_format = "4"';
const RULES = ['listRule', 'viewRule', 'createRule', 'updateRule', 'deleteRule'];

const swap = (app, from, to) => {
  for (const name of ['quill_docs', 'quill_updates']) {
    const c = app.findCollectionByNameOrId(name);
    for (const r of RULES) if (c[r] != null) c[r] = c[r].split(from).join(to);
    app.save(c);
  }
};

migrate((app) => swap(app, OLD, NEW), (app) => swap(app, NEW, OLD));

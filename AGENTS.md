# Quill

Markdown notes, private or shared in workspaces, with live sync between devices (Yjs over PocketBase). `docs/how-it-works.md`
explains sync, storage and permissions; `docs/hosting.md` running it; `docs/agents.md` the tools for agents.

## Commands

- `npm run build` typechecks (`noUnusedLocals`) and builds the app and its server (`server/`).
- `npm run build:demo` builds the demo that needs no server (`src/demo/`) to `dist-demo/`.
- `npm test` runs the logic tests (no PocketBase).
- `docker build -t quill-dev .` builds the image; `node test/image.mjs quill-dev` sets it up, restarts and restores it.
- `npm run test:sync` runs devices, people and agents against a throwaway Quill (the last build, or `QUILL_IMAGE`): live
  typing, offline merging, snapshots, deleting, privacy, workspaces, invitations, OAuth. `-- -t "^workspaces"` runs one part.
- `npm run test:session` runs the tests of `session/`.
- `npm run third-party` rewrites `THIRD_PARTY.md` after a package or PocketBase changes (CI checks it); `npm run build && npm run pictures` the
  pictures in `docs/images/`, from the sample notes (`src/agent/sample.ts`).
- `npm run build && npm run test:e2e` drives a computer and a phone in Chromium (`CHROME_BIN`, or Playwright's).
  `SHOTS=<dir>` keeps screenshots; a failure saves `failed-*.png`.

## Testing

- Test sync at the lowest level that shows the bug: `test/sync.pb.test.ts`. The e2e (`scripts/e2e.mjs`) is one
  scenario for the critical path (sign in on two devices, live typing, offline, move, search, trash, a page shared with a second
  person). Don't add browser checks for layout, wording or menus; update its selectors if the UI moves.

## Rules

- Never lose writing. A change to how notes are stored or sent needs a sync test showing edits from two devices
  (one of them offline) both survive.
- `src/lib/sync.ts` is the only code that talks to `quill_updates` and `quill_docs`. The agent tools' server opens notes
  with a `Sync` too (`src/agent/accounts.ts`). Views change notes through
  `src/lib/notes.ts` (the tree), the editor (a note's Yjs document) and `src/lib/whiteboard.ts` (a whiteboard's items),
  never by writing records.
- Anything particular to one host is a setting (`docs/hosting.md`, "Settings"), never in the code. The repository is public: no real
  names, addresses or notes in it.
- `session/` is shared with other apps and copied in. Change it there first, or keep the change small and general.
- A request for a person never uses PocketBase's superuser access. `/internal/` (`pocketbase/hooks/lib/internal.js`) is for
  Quill's own server, which must never pass it on.
- Store no token or code, only hashes (`pocketbase/hooks/lib/agents.js`). A change to signing in or agents needs a test of
  the attack it could open (`test/agents.pb.test.ts`, `test/people.pb.test.ts`).
- A request without a sign-in must get a 401, never an empty list: a device would take that for the truth.
- A record belongs to a person or to a workspace (`src/lib/workspaces.ts`, the only code that talks to
  `quill_workspaces` and `quill_members`). Every home has a document called `tree`, so every request for notes says which
  home it means (`homeFilter`).
- `src/demo/server.ts` stands in for PocketBase in the demo: a new collection, or a filter or request it doesn't know, is
  added there with a test in `test/demo.test.ts`.
- Rows in `quill_updates` are never edited. Only delete rows that have been merged into a snapshot written after
  reading the newest snapshots (see `compact`).
- The collection rules in `pocketbase/migrations/` are the only permission model for notes. Never edit an applied migration;
  add a numbered file.
- The editor (`src/ui/editor.tsx`, extensions in `src/lib/rich.ts` and `src/lib/rich-blocks.ts`, the `/` menu and
  block handle in `src/ui/block-menu.tsx`) is Quill's own, bound to Yjs. Every block needs a Markdown form
  (`src/lib/readable.ts`), so downloads and `quill_docs.markdown` keep it; add a test of it in `test/blocks.test.ts`.
- A new node or mark type, or a new attribute an older build would strip, needs a new format: older builds delete what
  their schema doesn't know when they open a note. Bump `FORMAT` in `src/lib/sync.ts` and add a migration that requires
  it (as `2_quill_format.js` does), and say so in the PR: every device must reload once.
- Agent tools (`src/agent/tools.ts`, served by `server/agents.ts`) change notes only through
  the library, as the views do, and each needs a test in `test/agent.test.ts`. A new block type needs a way in through
  `src/agent/markdown.ts` as well as out through `readable.ts`, with a round trip in `test/blocks.test.ts`.
- How a note is shown on one device (an open toggle, a folded heading, find) is kept in `src/lib/folds.ts` or
  decorations, never in the document.
- Preact 11 doesn't add `px` to numbers in inline styles, so write `${n}px`.
- No external requests from the app: fonts and code are bundled.
- Show visual design changes as a mockup and wait for approval first.
- Merging to `main` publishes the image, which running copies may pick up by themselves. Check with the owner before pushing there.
- A tag `v1.2.3` on `main` makes a release (`CONTRIBUTING.md`). Only the owner does that.
- What people see or run is described in `docs/`: change it in the same pull request.

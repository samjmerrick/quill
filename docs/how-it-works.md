# How Quill works

For anyone changing Quill, or wondering where their notes are. [CONTRIBUTING.md](../CONTRIBUTING.md) says how to build
and test it.

## The parts

One container runs all of it, and keeps everything in `/data`.

| | |
| --- | --- |
| `src/` | The app in the browser: Preact, with the [Tiptap](https://tiptap.dev) editor |
| `server/` | A small Node server: serves the app, answers agents at `/mcp`, starts PocketBase and passes `/api` and `/auth` on to it |
| `pocketbase/` | What Quill adds to [PocketBase](https://pocketbase.io): collections and their rules, invitations, agents' access |
| `session/` | Signing in, shared with other apps ([its own README](../session/README.md)) |
| `src/agent/` | Agents' tools, which work on the same documents as the app |

## Sync

Every note, and the page tree, is a [Yjs](https://yjs.dev) document (`src/lib/sync.ts`). Yjs merges edits made at the
same time, or made offline, without losing any of them, so there are no conflicts to resolve.

- **On the device:** each change is logged to IndexedDB as it's made (`src/lib/store.ts`), so closing the app straight
  after typing keeps it. Every device keeps all of its person's notes, which is what lets it open, edit and search with
  no signal.
- **Sending:** a change goes to PocketBase a moment later as a row in `quill_updates`. Changes made offline wait in the
  device's queue and go once it's back online.
- **The sync mark** shows the connection: Synced, Offline, or Connecting… at the start. Sending each change takes well
  under a second, so it stays still while you type and only says **Saving…** when changes have waited longer than four
  seconds.
- **Live:** every device listens to `quill_updates` through PocketBase's realtime events, so typing shows on the others
  in well under a second. Reconnecting (after sleep or losing signal) catches up from where it left off.
- **Snapshots:** any device merges rows older than ten minutes into `quill_docs.state` and deletes them, so a new device
  downloads one snapshot per note rather than every keystroke. Each snapshot also stores the note's title and Markdown
  (`quill_docs.title`, `markdown`), kept in PocketBase backups.

## Databases

Databases need no collection of their own. A database is a note of kind `database` in the page tree and its rows are the
notes inside it; a note's text links to pages and databases by id (`src/lib/blocks.ts`).

- **Columns, options and values** are flat keys in the notes' Y.Maps (`src/lib/databases.ts`), so two devices changing
  different cells, columns or options never overwrite each other. Changing the same cell on both keeps the later change.
- **A row's page** lists the columns in an order of its own (`pn:<column>`, a number) with some hidden (`ph:<column>`),
  each a key of its own on the database. Whether the hidden ones are being shown is remembered on each device.
- **A relation** is stored once. The column made first holds the links as `r:<column>:<row>` keys on its own rows, and
  the matching column in the other database reads its values from those keys, so the two sides can't disagree whatever
  devices do at once or offline. Linking from either side writes the same key.
- **Rollups, formulas, created and edited times** are worked out when rows are read, never stored. The times are the
  row's `created` and `updated` (typing in a row's text moves `updated` on at most every 20 seconds). Formulas are
  parsed and worked out by Quill's own small evaluator (`src/lib/formula.ts`, no `eval`).
- **An entry template** is a row marked `template: true`, and the database's `tpl` names the default one. A row made
  from it gets copies of its value keys and of its text's blocks, so the two are edited apart.
- **Saved views** are flat keys too (`w:<view>`, in `src/lib/views.ts`), which also hold a view's layout, board column,
  calendar date column, card fields, a table's hidden columns and column order, and what a board or gallery hides (by the
  column it's grouped by, so grouping by another and back keeps it). Its any/all choice and filter groups are keys of their own, written only when
  used, so views saved before those existed read the same. The board and gallery are `src/ui/board.tsx`. Which view is
  open is remembered on each device.

## Whiteboards

Whiteboards need no collection either. A whiteboard is a note of kind `whiteboard`, and what's on it is in the note's
own document, in a Y.Map of items (`src/lib/whiteboard.ts`, the only code that changes it).

- **An item** (sticky, shape, text, card or connector) is a Y.Map in which each property is a key of its own: `x`, `y`,
  `w`, `h`, colour, a card's `page` and `full`, a connector's ends `fi`/`ti` or `fx`/`fy`… Its words are a Y.Text; a
  sticky's are rich text, a Y.XmlFragment under `rt` edited by the note editor. So one device moving a sticky while
  another recolours it, or types in it, keeps both.
- **A connector** names the items it joins and is drawn to their edges, so it follows them wherever either device moves
  them.
- **Pages made on a board** have it as their parent. A page with no card gets one when the board is opened, as a page
  with no link does in a note.
- A board's words are searched, its cards count as links for **Linked from**, and its Markdown (for
  `quill_docs.markdown` and downloads) lists its stickies, text, cards and connectors. Where it's panned and zoomed is
  kept in the device's `localStorage`.

## Files

Files (images, attachments, Files cells, covers) are records in `quill_files` (`src/lib/files.ts`, the only code that
touches it), one per file, made once and never edited. A file's id is made on the device it's added on, so the note can
point at it straight away, offline too; the bytes are kept in the device's IndexedDB and queued, and upload once it's
online (a retry after a lost answer finds the record already there). A file added on another device is downloaded the
first time it's shown and kept, so it shows offline after that. Notes point at files by id: an image or file node's
`file` in the text (Markdown `![caption](quill-file:<id>)`, `[name](quill-file:<id>)`), a page's `cover` (and `coverY`,
how far down it's shown) on its entry in the tree, and `f:<column>:<id>` keys on a row for a Files cell (each file its
own key, so two devices adding files keep both). A copy of a page (a row made from a template, a duplicate) points at
the same files rather than copying them. **Deleting for good** names the files the deleted notes used; once the device
has caught up with the others, each one no note uses any more (notes in the trash count) is deleted, here and in
PocketBase. Taking an image out of the text, or changing a cover, doesn't delete the file, since undo (or another
device) can bring the reference back.

## Private notes and workspaces

Anyone who signs in gets an empty space of their own, which only they can read or write. A **workspace**
(`src/lib/workspaces.ts`) is a page tree, notes and files of its own that more than one person can see and edit. Every
record of notes or files belongs to one person (`owner`) or to one workspace (`workspace`), never both, and the
collection rules (`pocketbase/migrations/6_quill_workspaces.js`) are what enforces it: PocketBase answers a request for
anyone else's as if there were nothing. A file is `protected`: downloading it needs the sign-in of someone who may see
it, so a link to it is no use to anyone else.

- Whoever makes a workspace owns it: they invite people by email address, take them out, rename it and delete it (with
  everything in it, for everyone). Everyone in it can read and change all its notes.
- An invitation shows its workspace's name and whose it is; what's in it only once accepted. Inviting and accepting need
  a **verified** address: one whose person chose their password with a link from the server's owner.
- Sign-up is closed, but an invitation can bring in someone new (`pocketbase/hooks/lib/invitations.js`). Whoever made
  the workspace gets a link to pass on, good for a week and for one use, with which the invited person chooses a
  password and joins. It never changes an account that exists: its person signs in to use it. The inviter had the link
  as well, so an account made with it isn't verified, unless the inviter is the server's owner: it can use that
  workspace and its own private notes, and the rest once the server's owner sends it a password link. Nobody is told
  whether an address is invited or has an account.
- Each device keeps a person's private notes and every workspace they're in open (`src/lib/spaces.ts`), each with a
  `Sync` of its own, so all of them work offline and send what was written whichever is shown. They share one live
  connection. A link to a page opens the workspace it's in.
- Moving a page to a workspace copies it there with the pages inside it and their files, and puts the original in the
  trash. Links to pages left behind become their titles, since the others can't open them.
- Someone taken out can't read or send anything from then on. What their device had already kept stays on it, not shown.
- A workspace's notes don't go when the account of whoever wrote them is deleted.

## Accounts and Settings

The Settings window (`src/ui/settings.tsx`) has the account, its agents and the workspaces in one place. Workspaces are
records, changed under the collection rules. Accounts aren't: `src/lib/account.ts` asks the sign-in code (`session/`) at
`/auth/`, which answers with data instead of pages, checks who's asking each time, and refuses if someone else has
signed in since in another tab. None of it is kept on the device, so it needs a connection. A new password also ends the
live connection's sign-in, so the app subscribes again after one (`Spaces.signedInAgain`).

## Recents

The pages a person opened last are a document of their own, `recents` (`src/lib/recents.ts`), always among their private
notes: it holds a map for each home, of a note's id to when it was opened. So they follow the person between devices and
merge like everything else, and others in a workspace can't read what someone opened there. Which sections of the sidebar
are closed is kept in each device's `localStorage`.

## Icons, favourites, mentions and copies

Page icons and favourites are flat keys on a note's entry in the tree (`icon`, and `fav`, a number the favourites are
sorted by; `src/lib/page-keys.ts`, `src/lib/pages.ts`), so an icon set on one device and a favourite added or dragged on
another both stay; dragging a favourite only rewrites its own number (unless the gap runs out). **Mentions** are an
inline node in the text (`src/lib/mention.ts`) like a page link, but `watchLinks` only watches page links, so mentions
never move pages. **Backlinks** are read from the texts on the device (`src/lib/backlinks.ts`), kept per note until its
text changes. **Duplicate** writes new notes and new text: each copied tree key and block is copied, and ids of the
notes copied (in links, mentions, relation keys, a database's entry template) are swapped for their copies, so a device
editing the original meanwhile changes only the original. **Templates** are the pages inside a note of kind `templates`;
if two devices each make one before they meet, both are read.

## The demo in the browser

`npm run build:demo` builds the same app with `src/demo/` in it, which other builds leave out. There, `src/demo/server.ts`
answers the app's requests to `/api` and `/auth` inside the page, from records it keeps in IndexedDB, and passes changes
between tabs as PocketBase does between devices. `Sync` and `Files` don't know the difference. It answers only what the
app asks today and refuses anything else, so a new collection, filter or request needs adding there too.

## Formats

An older build's editor deletes any kind of block it doesn't know as soon as it opens a note holding one, and that
deletion would sync. So every request says which format the build writes (`X-Quill-Format`, `FORMAT` in
`src/lib/sync.ts`) and the collection rules (`pocketbase/migrations/2_quill_format.js`, then `4_quill_format_3.js` for
images and files, `5_quill_format_4.js` for whiteboards and `6_quill_workspaces.js` for workspaces) only let the current
one read or write. An app left open from before an update shows Offline until it's reloaded; what was typed in it waits
on the device and is sent by the new build.

## When a sign-in ends

When a sign-in ends (it ran out, or the password was changed), the server answers 401 rather than with empty lists, so a
device never takes it for "nothing there" or "deleted". The notes stay open, what's written waits in the device's queue,
and it's sent once the same person has signed in again. Each request also says whose notes it's for (`X-Quill-Person`),
and is refused if someone else has signed in in that browser since, so two people's notes never mix.

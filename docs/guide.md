# User guide

- [Writing](#writing)
- [Images, files and covers](#images-files-and-covers)
- [Pages](#pages)
- [Databases](#databases)
- [Whiteboards](#whiteboards)
- [Workspaces](#workspaces)
- [Finding, deleting and taking notes out](#finding-deleting-and-taking-notes-out)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [On a phone](#on-a-phone)

Quill opens the note you had open last. If there is none, it opens your most recent one, or a new one. The sidebar lists
your notes, and slides in from the menu button on a phone.

## Writing

A note has a title and text, edited in place. Type Markdown as you go (`# `, `- `, `1. `, `> `, `**bold**`, `` `code`
``), type `/` for blocks, or select text for a toolbar: bold, italic, strike, code, link and **colour** (of the text or
its background). Tables pasted in are kept.

**Blocks,** all in the `/` menu:

- Headings, lists, quotes, code and dividers.
- **To-do lists** (`[] ` or `[ ] `). Ticked items are greyed and struck through.
- **Toggles** (`>> `): a line that opens to show the blocks inside it.
- **Callouts:** an icon on a tinted box. It's 💡 unless you click it to choose another.
- **Columns:** two or three side by side, stacked on a phone.
- **Equations** (`$$ ` for a block, `$x^2$` in a line): LaTeX, drawn with KaTeX. Click one to edit it.
- A **table of contents:** the note's headings, kept up to date. Click one to go to it.
- Pages, databases, whiteboards, images and files, described below.

A caret beside a heading **folds** everything under it, up to the next heading of its level. Which toggles are open and
which headings are folded is remembered on each device and doesn't change the note.

**Moving and changing blocks.** On a computer, hover a block for **+** (a new block under it, with the `/` menu) and
**⠿** (drag it somewhere else, or click for **Turn into**, **Colour**, **Duplicate** and **Delete**). On a phone, select
some text for **Turn into** in the toolbar.

- **Turn into ▸ Page** makes a block (a line, heading, bullet, to-do, quote…) a page inside the note, named by its first
  line and holding the rest. A link to it takes the block's place, and a bullet or to-do keeps its bullet or tick.
- **Turn into ▸ Database** makes a list a database in its place: a row per item, named by its first line (the rest of
  the item goes into the row's text), with a to-do list's ticks in a **Done** column.
- A database in the text turns into a **Bulleted list** or **To-do list** of its rows' names, ticked by its first
  checkbox column. The database goes to the trash, with its rows' text and other values.

**Copying** text out of a note copies it as Markdown, so a list pasted elsewhere stays a list (`- [ ]` for a to-do).

**Mentions:** type `@` for a menu of pages (matching their titles, like search) and dates (Today, Tomorrow, or one
typed: `20 dec`, `fri`, `2027-01-04`). A page mention shows its icon and current title and opens it. Unlike a `/page`
link it doesn't put the page inside this one, and deleting it trashes nothing. A date shows as a day.

**Full width** in a note's ⋯ menu widens that note on every device.

## Images, files and covers

- **Images:** paste or drop one into a note, or type `/image` (on a phone it opens the photo picker). It's shown at the
  text's width with a caption under it; select it to add one. Drag either side to make it narrower. The width is kept on
  every device.
- **Other files** (pasted, dropped or `/file`) become a chip in the line with their name and size. A click opens it
  (images, PDFs, text) or downloads it.
- A file shows straight away from the device's own copy, also offline, and uploads when there's a connection. Files can
  be up to **20 MB** each.
- **Covers:** **Add cover** above a page's title puts an image full width above it. At the cover's top right are
  **Change** (another image, or Remove) and **Reposition** (drag the image up or down, then Done).
- **Icons:** **Add icon** above the title picks an emoji, found by name, one of Quill's own icons, or a picture of
  yours. Click the icon, above the title or in the sidebar, to change or remove it. It shows wherever the page does:
  sidebar, favourites, breadcrumbs, links, search and database rows.

On a computer, hover the top of the page to see **Add icon** and **Add cover**.

## Pages

**Any note can hold other notes,** to any depth. There are no folders. A page is linked from the text of the note it's
in, anywhere in a line: type `/page`, or press `P` for one with a link at the end. Breadcrumbs above a page lead back
up.

- Taking a page's link out of the text moves the page to the trash, with Undo. A page with no link at all gets one when
  the page it's in is opened.
- On a computer, hover a note in the sidebar for **+** to add a page inside it. Drag a note onto another, onto a
  breadcrumb, or onto **Notes** for the top level. Drag it to the top or bottom edge of another to put it above or below
  that one.
- Pages are listed by title until they're dragged into an order, which is kept on every device. Pages added later go
  after them.
- Above the pages, the sidebar has your **Favourites** (**Add to favourites** in a note's ⋯ menu, or the star at its
  top) and **Recents**, the last five pages you opened, without the one open now. Recents are the same on all your
  devices, each workspace has its own, and nobody else sees yours.
- Click **Favourites**, **Recents** or **Notes** to close or open that part. Each device remembers what's closed.
- Drag the sidebar's right edge to make it wider, or double-click it to reset. The width is kept on each device.
- A note's ⋯ menu has **Turn into ▸** (page, database or whiteboard) and **Move into…**. New pages, databases and
  whiteboards are made from the note itself: `/` in its text, a board's tools, a database's **New**.

**Inside or elsewhere.** Where one page shows another (a link or mention in its text, a database in it, a card on a
whiteboard), a page that lives somewhere else has a small arrow on its icon and says where it is ("in Finance"; a
mention says so on hover). Taking a link or card off only trashes a page that's inside.

**Favourites:** **Add to favourites** in a note's ⋯ menu, or the star in its top bar, lists it above the tree. Drag them
into order (press and hold on a phone), or drag a page from the tree onto them. A favourite in the trash leaves the list
until it's restored.

**Linked from:** a page's ⋯ menu has **Linked from N pages** when other pages link to it or mention it, with the line
around each. It works offline.

**Duplicate** (⋯ menu) copies a page next to it as "… (copy)": its icon, text and the databases in it, with their
columns, views and rows. **Duplicate with pages inside** copies the pages in it too, and links between the pages copied
point at the copies. A plain Duplicate mentions the original's inside pages rather than taking them.

**Templates:** **Save as a template** (⋯ menu) puts a copy, with its pages inside, in a **Templates** page at the top of
the tree. Once there are templates, a new page (`N`, `P`, `/page`, the sidebar's **+**) starts with a choice: **Empty
page** or a template, copied with the pages inside it.

## Databases

A database is a table in which each row is a page. Type `/database – inline` for one in the text, or
`/database – full page` for a link to one that opens as a page of its own, wider than the text. **Open** a row (**›** on a phone) to write
in it, with its values listed above the text.

A database is a kind of page, so it's listed in the sidebar under the page it's in (its rows aren't). Deleting a row or
a database moves it to the trash like any note.

### Columns

**+** at the end of the header adds a column. Rename it by typing in its header and resize it by dragging the header's
edge (double-click resets). Its icon opens its menu, to set up a relation, rollup or formula, or remove it. Drag a
header to move the column in that view (press and hold on a phone).

On a row's page the columns are its properties. Drag one by its name to move it (press and hold on a phone), or click
the name to rename it, change its type or **hide** it. Hidden properties are listed when you click *3 more properties*,
and dragging one in or out of that list hides it or shows it. The order and what's hidden are the same on every row's
page in the database, and separate from its tables.

- Text, number, date and checkbox.
- **Choice** and **multiple choice:** cells open a list where options are added and removed.
- **URL** (opens in a new tab), **email** (writes an email) and **phone** (calls).
- **Files:** chips that open them. Click the cell to add or remove files.
- **Created time** and **edited time,** filled in by themselves.
- **Relation:** links rows to rows of another database, or the same one. Pick them from a list that narrows as you type;
  they show as chips that open the row. It works both ways: setting one up names the matching column the other database
  gets, which shows the links from its side and can link from there too.
- **Rollup:** reads through a relation. Choose a field of the related rows (or their names) and what to show of it:
  count, count not empty, sum, average, min, max, earliest, latest, or the values.
- **Formula:** works something out from the row's other fields, like `if(Status == "Done", 0, Pages - Read)`.

Formulas know fields by name (`prop("Pages left")` for a name with spaces), numbers, `"text"`, `+ - * / %`, comparisons,
`and or not`, and
`if() round() floor() ceil() abs() min() max() concat() length() lower() upper() contains() empty() now() dateBetween(a, b, "days")`.
The editor shows the result for a row as you type. One that can't be worked out says why in its cell.

### Views

Above a table, each saved view is a tab. **+** adds one. Right-click a tab, or click the open one, to rename, duplicate
or delete it. Each view keeps its own settings, and a table its own order of columns, which only
change what's shown:

- **Filter** keeps rows matching conditions on any field: "Show rows where **all** / **any** of these match", with
  groups of conditions (**Add a group**) that each match all or any of their own.
- **Sort** orders by one or more columns, ascending or descending, with empty values last.
- **Group** splits a table, gallery or list by a field.
- **Hide** a board's columns or a gallery's groups with the ⋯ on their heading, or with the eyes in *Board columns* or
  *Group*, which also bring them back. Their cards are kept. *Hide empty columns* leaves out a board's columns with no
  cards. Drag the options of a choice column there to change their order.
- **Layout** (the last button of the bar) shows it as one of these. *Card fields* picks the columns that cards show.
  - A **table**.
  - A **board:** a column for each option of a choice column (chosen with *Board columns*), plus one for rows with no
    value. Drag a card to another column to change its value (press and hold on a phone; a card's ⋯ also has *Move
    to…*).
  - A **gallery:** the cards in a grid.
  - A **calendar:** a month, starting on Mondays, with each row on the day of a date field, chosen with *By*. ‹
    **Today** › moves between months, and which one is shown is remembered on each device. Drag an entry to another day
    to change its date (press and hold on a phone), or onto **No date**, where rows without one are listed. A day's
    **+** adds a row on it. On a phone it's a week, with the chosen day's entries below.
  - A **list:** one line per row, with the card fields on the right.

### Entry templates, and moving rows

**New ▾** at the end of the bar makes a row from an **entry template**: its values and text are copied into the new row.
Templates are kept in the database but hidden from its views, search and the sidebar. **+ New template** opens a new
one, with a banner saying it's a template. One can be used for every new row, wherever it's added.

Move a page into a database (**Move into…**, or drag it onto the database in the sidebar) and it's a row. Move a row out
(**Move into…**, or drag the ⠿ beside its name onto a page in the sidebar) and it's a page again; its values are kept in
case it goes back. **Turn into ▸ Database** in a page's ⋯ menu makes the page a database whose rows are the pages inside
it. Its own text is kept, and shows again if it's turned back. A database's **Turn into ▸ Page** makes its rows pages
again and sends its templates to the trash.

## Whiteboards

**New whiteboard** in the sidebar, or `/whiteboard` in a note, makes a page that's a canvas with no edges.

**Getting around:** drag the background (or hold Space, or use the hand), scroll to pan, and pinch or `Ctrl`/`⌘` +
scroll to zoom. **Fit** shows everything, and a click on the minimap goes there. Where it's panned and zoomed is kept on
each device.

**Things to put on it,** from the tools along the bottom:

- **Stickies** and **shapes** (rectangle, ellipse or diamond; click, or drag to size) take a colour from the palette.
  Double-click one, or press `Enter`, to type in it. Double-click the background for a new sticky. A sticky's text can
  be formatted as a note's is.
- **Connectors** join two things and follow them. Drag from one to another with the tool, or from one of the dots around
  a selected item. Select one to make it curved, straight or elbowed, dashed, with an arrow at either end or both;
  double-click it for a label.
- **Text.**
- **Pages** and **databases** are cards. **Preview** shows a page's icon, title and properties (a row's values, or when
  it was made and edited), or a database's first rows. **Full page** is the page or database itself, to use right there.
  **Open ↗** or a double-click goes to it. Pages made on a board are inside it: taking the card off moves the page to
  the trash, with Undo. **+** shows a page that lives elsewhere.

**Arranging:** click to select, Shift-click or drag a box round several, drag to move them, and drag a corner to resize.
Things snap to the edges and middles of what's around them, with a guide line. **Snap**, by the zoom, turns that off or
on for this device; hold `Alt`/`⌥` for the other.

**Turn into ▸ Whiteboard** in a page's or database's ⋯ menu makes it one, with the pages inside it (a database's rows)
as its cards. A page's text is kept and shows again after **Turn into ▸ Page** (or **Database**).

## Workspaces

The name at the top of the sidebar says whose notes these are: **Private**, only yours, or a workspace's. Click it to
switch, make a **New workspace…**, see the **People in** one, or open **Settings…**, which has all your workspaces and
your account.

- Whoever made a workspace invites others by email address. Quill sends no email: the invitation is waiting in the
  sidebar when they sign in with that address. Someone without an account needs the link beside their name
  there.
- Everyone in a workspace can see and edit all its notes. Whoever made it can rename it, take people out, and delete it
  with everything in it.
- **Move into…** also lists the pages of your other workspaces. That's how a private page is shared, with the pages
  inside it and its files. The original goes to the trash where it was.

**Settings…** is also where you change your password, see connected [agents](agents.md) and sign out. The owner of the
server can click someone in a workspace there to look after [their account](hosting.md#people).

## Finding, deleting and taking notes out

- **Search** (`S`, or the magnifier on a phone) looks through the titles and text of every note on the device, so it
  works offline. Every word must match, and titles come first.
- **Find in page** (`Ctrl+F` or `⌘F`) highlights every match in the open note.
- **Trash:** deleting moves a note to the trash with the pages inside it, with Undo. From there, restore it, or delete
  it for good: on every device, with the files no other note uses.
- **Download as Markdown** in a note's menu saves a `.md` file. To-dos are `- [ ]`, toggles `<details>`, callouts a
  quote starting with their icon, equations `$$…$$` and `$…$`, highlights `<mark>`. Columns are written one after
  another, the table of contents as a list of the headings, and text colour is left out.

## Keyboard shortcuts

Single letters, whenever you're not typing:

| | |
| --- | --- |
| `S` | Search |
| `N` | New note |
| `P` | New page inside the open note |
| `E` | Edit the open note |
| `M` | Move the open note into another |
| `T` | Trash |
| `Esc` | Stop editing |
| `Ctrl+F` / `⌘F` | Find in the open note. `Enter` or `↓` for the next, `Shift+Enter` or `↑` for the one before, `Esc` to close |

While a whiteboard is open, letters are its tools:

| | |
| --- | --- |
| `V`, `H` | Select, hand |
| `S`, `R`, `C`, `T` | Sticky, shape, connector, text |
| `P`, `D` | Page, database |
| `Shift+1` | Show everything |
| `Enter` | Type in what's selected |
| Arrow keys | Nudge |
| `Delete` | Take off |
| `Ctrl+D` / `⌘D` | Duplicate |
| `Ctrl+Z` / `⌘Z` | Undo |
| `Ctrl+B` / `⌘B` and the rest | Format a sticky's text |

## On a phone

Install Quill from the browser (**Add to Home Screen**) for an app of its own, which also opens with no signal. That
needs [HTTPS](hosting.md#other-devices-https-and-a-proxy). Back goes up to the page a note is in. Quill is light or dark
with the device; its look is after the Minimal theme for Obsidian.

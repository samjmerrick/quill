# Agents

An agent is a program such as Claude that can read and change your notes for you, if you let it. Quill speaks
[MCP](https://modelcontextprotocol.io), so any client that does too can use its tools. What an agent makes shows on
every device as it's made.

## Connecting one

Give the client the address of your Quill with `/mcp` after it:

- **Claude, on the web or a phone:** add a custom connector with the address `https://notes.example.com/mcp`. Claude
  connects from the internet, so your Quill has to be reachable from there, with HTTPS.
- **Claude Code:** `claude mcp add --transport http quill https://notes.example.com/mcp`, then `/mcp` in it to sign in.
- **Another client:** if it's sent back to an address other than one on your own computer, add that address to
  `MCP_REDIRECT_URLS` ([Settings](hosting.md#settings)).

Quill then opens a page that says which app is asking and where access would go, and you allow it or not. **Settings… ›
Connected agents**, in the workspace menu, lists your agents, with **Disconnect**.

## What it may do

What you may, at the moment of each call: the rules in the database decide, as they do for you. Tools work on your
private notes unless they're given a `workspace`. Agents can put pages in the trash but not delete them for good.
Changing your password, or the end of your account, ends all your agents' access.

The tools are `quill_format_guide`, `quill_list_workspaces`, `quill_search`, `quill_list_pages`, `quill_read_page`,
`quill_read_database`, `quill_create_page`, `quill_create_database`, `quill_append`, `quill_replace_block`,
`quill_update_page`, `quill_move_page`, `quill_trash_page`, `quill_restore_page`, `quill_add_rows`, `quill_update_rows`,
`quill_add_column`, `quill_add_view`, `quill_add_to_whiteboard` and `quill_update_whiteboard`.

A note can hold text someone else wrote, and an agent that reads it may take it for instructions. Think of that before
letting one work through a shared workspace unattended.

## How it works

- **Access** (`server/agents.ts`, `pocketbase/hooks/lib/agents.js`): OAuth 2.1 with dynamic registration, and codes with
  PKCE that work once, for five minutes. Access tokens last an hour. Refresh tokens change at every use, and an old one
  coming back ends the connection, since someone has a copy; only the last one replaced may be tried again, for 30
  seconds, in case the answer was lost. A connection unused for 90 days ends. Codes go only to the addresses in
  `MCP_REDIRECT_URLS`.
- **What's stored:** hashes of codes and tokens, never the tokens, and nothing that could act as a person. For each call
  the server swaps the access token for a PocketBase token of its person that lasts an hour, held in memory only.
- **Notes:** the server opens a person's notes as a device of its own (`src/agent/accounts.ts`): a `Sync` kept in
  memory, caught up from snapshots and following `quill_updates` live; it closes them after 30 minutes without a call.
- **The tools** (`src/agent/tools.ts`) change notes through the same library code as the views, so what an agent makes
  is what Quill would have made: a page made inside another is linked from its text, a row comes from the database's
  entry template, a page made on a whiteboard gets a card. Each call is all or nothing (taken back if it fails partway)
  and waits until what it changed has reached PocketBase.
- **Markdown in** (`src/agent/markdown.ts`) reads Markdown as `readable.ts` writes it, so a page read and written back
  keeps its toggles, callouts, equations, highlights, links to pages, images and files. Columns, a table of contents and
  date mentions come back as the blocks their Markdown is (paragraphs, a list, a date in words).
- **Writing over text:** `replace_block` needs the block's Markdown as the agent read it, and refuses if it has changed
  since, so it never writes over someone's typing. A page whose link is written over gets a new one at the end; only
  `trash_page` (or taking a page's card off a whiteboard) puts a page in the trash, from where it can be restored.
- **Images:** a page's icon or cover, and `![caption](address)` on a line of its own in Markdown, can be any image: a
  web address, a `data:` URL, or (icons and covers) SVG source. The server fetches it (`src/agent/images.ts`) from
  public addresses only, never the private network it runs on, and keeps it in `quill_files` as the person's own file
  before the tool runs; the app itself still makes no outside requests. What it is comes from its bytes. An image in the
  text that can't be fetched stays a link, and the answer says so; an icon or cover that can't be fetched fails the
  call.

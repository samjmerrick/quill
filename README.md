<img src="docs/images/banner.png" alt="Quill: Markdown notes that stay the same on every device as you type, even offline." width="100%">

[![Licence: MIT](https://img.shields.io/badge/licence-MIT-5b7083)](LICENSE)
[![CI](https://github.com/samjmerrick/quill/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/samjmerrick/quill/actions/workflows/ci.yml)
[![Image: ghcr.io](https://img.shields.io/badge/image-ghcr.io-5b7083)](https://github.com/samjmerrick/quill/pkgs/container/quill)

Quill is a notes app you host yourself: one container, with everything in one folder. Write on your computer and it
shows on your phone as you type. Keep writing with no signal, and it all comes together when you're back.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/page-dark.png">
  <img src="docs/images/page-light.png" alt="A note about an allotment, with a cover, a to-do list, a callout and a table of what to plant. The other notes are listed at the side.">
</picture>
</p>

- **Live and offline:** every device keeps all your notes. Edits made at the same time, or offline, are merged.
- **Markdown as you type,** or `/` for blocks: to-dos, toggles, callouts, columns, equations, images and files.
- **Pages inside pages,** to any depth, with links, mentions, favourites, templates and search.
- **Databases:** tables, boards, galleries, calendars and lists, with filters, relations, rollups and formulas.
- **Whiteboards:** stickies, shapes and connectors, with your pages and databases on them.
- **Workspaces** to share with other people. Everything else is private to you.
- **For agents:** Claude and others can read and write notes over MCP, if you let them.
- **Yours:** no outside requests from the app, a backup every night, and any note downloads as Markdown.

<table>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png"><img src="docs/images/board-light.png" alt="A database of books as a board: to read, reading and done."></picture></td>
    <td width="30%" rowspan="2"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png"><img src="docs/images/phone-light.png" alt="The allotment note on a phone."></picture></td>
  </tr>
  <tr>
    <td><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/whiteboard-dark.png"><img src="docs/images/whiteboard-light.png" alt="A whiteboard with three stickies joined to a shape, and a page beside them."></picture></td>
  </tr>
</table>

The **[user guide](docs/guide.md)** has all of it, with the keyboard shortcuts.

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) with Compose. In an empty folder:

```sh
curl -O https://raw.githubusercontent.com/samjmerrick/quill/main/docker-compose.yml
docker compose up -d
docker compose logs quill      # shows the setup code
```

Open `http://localhost:8000`, enter the code and choose an email address and password. That's the owner's account.

## Running it

[docs/hosting.md](docs/hosting.md) has the details of each of these.

- **Settings** are environment variables, in a file called `.env` beside `docker-compose.yml`. The one most people need
  is `PUBLIC_URL`, the address you open Quill at. [All of them](docs/hosting.md#settings).
- **Signing in** is by email address and password. Sign-up is closed: people come in by an invitation to a workspace, with
  a link you pass on. Forgotten your password? The owner makes a new link in **Settings…**, or on the server:
  `docker compose exec quill quill people link you@example.com`. A sign-in service (OpenID Connect) is optional.
  [People](docs/hosting.md#people).
- **HTTPS** is needed to use Quill from other devices, install it on a phone and open it offline. Put a reverse proxy in
  front; [the example with Caddy](docs/hosting.md#other-devices-https-and-a-proxy) is three short files.
- **Backups** are made every night, and the last three are kept in `/data/backups`. Copy them to another disk too.
  [Backing up and restoring](docs/hosting.md#backups).
- **Upgrading** is `docker compose pull && docker compose up -d`. [Keep a copy first](docs/hosting.md#upgrading).

## Agents

Give a client that speaks [MCP](https://modelcontextprotocol.io) the address of your Quill with `/mcp` after it. You
sign in, see what it asks for, and allow it or not. It can do what you can, and you can disconnect it at any time.
[More about agents](docs/agents.md).

## Developing and contributing

```sh
npm ci && npm run build && npm test
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest, and [how Quill works](docs/how-it-works.md) explains sync, storage and
permissions. Please report security problems [privately](SECURITY.md).

## Licence

[MIT](LICENSE). [THIRD_PARTY.md](THIRD_PARTY.md) lists what Quill is built with.

# Hosting Quill

One container holds the app, its server and the [PocketBase](https://pocketbase.io) with your notes. It serves plain
HTTP on one port and keeps everything in `/data`. The [README](../README.md#quick-start) says how to start it.

- [Settings](#settings)
- [Other devices: HTTPS and a proxy](#other-devices-https-and-a-proxy)
- [People](#people)
- [Backups](#backups)
- [Upgrading](#upgrading)
- [Moving to another machine](#moving-to-another-machine)
- [A demo](#a-demo)

Commands are for the folder with `docker-compose.yml` in it.

## Settings

Environment variables. Put them in a file called `.env` beside `docker-compose.yml`, one `NAME=value` on a line, and run
`docker compose up -d` again. Empty counts as unset.

| Setting | |
| --- | --- |
| `PUBLIC_URL` | The address people open, with no path. `http://localhost:8000` unless set. Changes sent from any other address are refused |
| `PORT` | The port on this computer. 8000 unless set |
| `INSTANCE_LABEL` | A small label in the app and on the sign-in pages, to tell two Quills apart |
| `TRUSTED_PROXY` | How many proxies stand in front, each adding the address it saw to the end of the header. 0 unless set: the header is ignored. Too high a number lets visitors choose their address, and so avoid the limits on guessing |
| `TRUSTED_PROXY_HEADER` | `X-Forwarded-For` unless set. For a header your proxy overwrites with one address, use that name and `TRUSTED_PROXY=1` |
| `MCP_REDIRECT_URLS` | Where agents may be sent their access, separated by spaces: whole addresses, or `http://localhost:*` for any port and path. Unless set: Claude's (`https://claude.ai/api/mcp/auth_callback`, `https://claude.com/api/mcp/auth_callback`), `http://localhost:*` and `http://127.0.0.1:*` |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | Adds a "Continue with …" button for a sign-in service that speaks OpenID Connect. Its callback address is `PUBLIC_URL` + `/auth/oidc/callback`. It signs in people who have an account here, by their confirmed address, and never makes one |
| `ADMIN_UI` | 1 opens PocketBase's own admin page at `/_/`, which can read and change everything. Off unless set. Make an account for it with `docker compose exec quill quill admin <email> <password>` |
| `DEMO` | 1 signs every visitor in to a sample account. Only works on data made by `quill sample-data`, and agents can't connect |

Without Docker Compose, `PORT` is the port Quill listens on and `DATA_DIR` the folder it keeps everything in (`/data` in
the container).

## Other devices: HTTPS and a proxy

`docker-compose.yml` lets only this computer connect. For other devices, put a reverse proxy with **HTTPS** in front:
browsers only keep an app for use offline, or let you install it, from a secure address.

With [Caddy](https://caddyserver.com), which gets certificates by itself, it takes three files beside
`docker-compose.yml`. You need a name that leads to this machine (here `notes.example.com`), and ports 80 and 443 open
to it.

`Caddyfile`:

```caddyfile
notes.example.com {
	reverse_proxy quill:8000
}
```

`docker-compose.override.yml`, which Compose reads by itself:

```yaml
services:
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data # its certificates
volumes:
  caddy-data:
```

`.env`:

```ini
PUBLIC_URL=https://notes.example.com
TRUSTED_PROXY=1
```

Then `docker compose up -d`, and open `https://notes.example.com`.

Any other proxy or tunnel works too, if it:

- passes on live updates as they come, without buffering `/api/realtime`;
- lets uploads of 20 MB through;
- sends `X-Forwarded-For`, counted in `TRUSTED_PROXY`.

## People

Sign-up is closed. Whoever enters the setup code is the owner, and brings others in by inviting them to
[a workspace](guide.md#workspaces): someone new gets a link to choose a password with, which the owner passes on (Quill
sends no email). Anyone else can do the same for a workspace of theirs.

In **Settings…**, in the workspace menu, the owner can click someone in a workspace to make them a new password link, let
them manage accounts too, or delete their account. It shows only people in a workspace the owner is in. For anyone else,
or to add someone without a workspace, use the server:

```sh
docker compose exec quill quill people list
docker compose exec quill quill people add someone@example.com
docker compose exec quill quill people link someone@example.com      # a new password link
docker compose exec quill quill people role someone@example.com owner
docker compose exec quill quill people sign-out someone@example.com  # everywhere
docker compose exec quill quill people remove someone@example.com    # with their private notes
```

The list says what someone still lacks:

- **No password yet:** they haven't used their link. A new one replaces it.
- **Address not confirmed:** they came in by a workspace invitation and chose a password, but whoever invited them had
  that link too, so it doesn't show that the address is theirs. They can use that workspace and their own private notes.
  To make workspaces or join others, they need a password link from the owner.

[session/README.md](../session/README.md) says how signing in works.

## Backups

Every night at 03:00 (UTC, unless the container has a time zone) PocketBase copies everything, files included, into
`/data/backups`, and keeps the last three. They're on the same disk, so copy them elsewhere too:

```sh
docker compose cp quill:/data/backups ./quill-backups
```

To go back to one:

```sh
docker compose stop
docker compose run --rm quill quill restore            # lists them
docker compose run --rm quill quill restore <name>.zip
docker compose up -d
```

What was there before is moved to `backups/before-restore-<time>`, never deleted. Notes written since the copy was made
stay on the devices that have them, but may be missing on others, so download what you need from **Note actions** (⋯)
first. Agents' connections go back to what they were too: look at **Connected agents** after.

## Upgrading

```sh
docker compose stop
docker compose run --rm -T quill tar -C /data --exclude=./backups -cz . > quill-before.tar.gz
docker compose pull
docker compose up -d
```

The first two lines keep a copy of everything as it was. Quill brings its database up to date when it starts, and an
older version may not work with it afterwards: to go back, use the old version with that copy. Each device picks up the
new app the next time it's opened. One left open from before may show Offline until it's reloaded; what was written in
it is kept and sent.

`latest` is the newest release. To choose when to move, name a version in `docker-compose.yml`, such as
`ghcr.io/samjmerrick/quill:1.2` (its fixes only) or `:1.2.3`. `main` is what's being worked on.

## Moving to another machine

Take a backup (above) and `docker-compose.yml` with your `.env` to the new machine. In that folder, with the backup
beside them:

```sh
docker compose run --rm -v "$PWD:/from:ro" quill sh -c 'mkdir -p /data/backups && cp /from/<name>.zip /data/backups/'
docker compose run --rm quill quill restore <name>.zip
docker compose up -d
```

Everyone's sign-ins and passwords move with it. At a new address (`PUBLIC_URL`), people sign in again. Before you turn
the old one off, open Quill on each device and check that it says **Synced**: what a device hasn't sent yet stays at the
old address.

## A demo

There are two, both with sample notes and no signing in.

### In each visitor's browser

For a public site. It needs no server: `npm run build:demo` makes a folder of files, `dist-demo/`, for any static host. What a
visitor writes, files too, is kept in their own browser, so visitors never see each other's and none of it reaches you.
**Demo**, at the top, says so, and **Start again** brings the sample notes back. Nobody can be invited to a workspace, and
agents can't connect.

- Give it a name of its own, not a folder of another site.
- Every path that isn't a file should answer with `index.html`. `404.html` is a copy of it, for hosts that only have that.
- `VITE_GET_QUILL=https://example.com npm run build:demo` sets where **Get Quill** leads. This repository, unless set.

### On a server

Everyone is signed in to the same account, so they see each other's changes. It needs an empty data folder, so use another folder, or another
project name:

```sh
docker compose run --rm quill quill sample-data
DEMO=1 docker compose up -d
```

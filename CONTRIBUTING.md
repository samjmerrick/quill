# Contributing

Bug reports, ideas and pull requests are welcome. For something large, or a change to how Quill looks, please open an
issue first. Report security problems [privately](SECURITY.md).

## Developing

You need Node.js 22.18 or later, and Docker for the image.

```sh
npm ci
npm run build                      # typecheck, build the app to dist/ and the server and its commands to dist-server/
npm run build:demo                 # the demo that needs no server, to dist-demo/
npm test                           # logic tests
npm run test:session               # signing in (session/, shared with other apps)
npm run test:sync                  # devices, people and agents against a throwaway Quill
npm run test:e2e                   # a computer and a phone in Chromium (CHROME_BIN, or Playwright's)
docker build -t quill-dev . && node test/image.mjs quill-dev      # the image: setup, restart, restore, demo

mkdir -p pb_data && PB_BIN=$(scripts/pocketbase.sh) DATA_DIR=pb_data npm start      # at http://localhost:8000
```

`npx playwright-core install --only-shell chromium` downloads a Chromium. `test:sync` and `test:e2e` use the server last
built, or an image: `QUILL_IMAGE=quill-dev npm run test:sync`. PocketBase is downloaded the first time and checked
(`session/pocketbase.mjs`), or is the one at `PB_BIN`.

For `npm run dev`, start the server as above with `PUBLIC_URL=http://localhost:5173` as well: Vite passes it what's its.

## Where things are

[docs/how-it-works.md](docs/how-it-works.md) explains sync, storage and permissions. [AGENTS.md](AGENTS.md) has the
rules to keep to, for people as much as for coding agents. The first: never lose writing.

- After adding or updating a package, run `npm run third-party`, which lists licences in
  [THIRD_PARTY.md](THIRD_PARTY.md).
- `npm run build && npm run pictures` makes the pictures in `docs/images/` again, from the sample data
  (`src/agent/sample.ts`). Use only invented notes and names, there and in tests.

## Releases

A push to `main` publishes the image `main`. For a release, tag a commit on `main`:

```sh
git tag v1.2.3 && git push origin v1.2.3
```

The same tests run on it. Then the image is published as `1.2.3`, `1.2` and `latest`, and a GitHub release is made with
the list of changes. A fix for an older version doesn't move `latest`. If a change needs something from whoever runs
Quill, add it to the top of the release's notes.

By contributing you agree that your work is under the [MIT licence](LICENSE).

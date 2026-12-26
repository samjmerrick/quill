// Writes THIRD_PARTY.md: what is in the built page, the server and the image besides Quill's own code, with its licences.
//   npm run third-party            after adding or updating a package, or PocketBase
//   npm run third-party -- --check fails if the file is out of date, or a licence isn't one known to go with MIT (CI)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { VERSION } from '../session/pocketbase.mjs';

const root = join(import.meta.dirname, '..');
// Another one needs its text in licences/ and below.
const ALLOWED = ['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0'];

// PocketBase is one program with these in it: `go version -m pocketbase` lists them. Look at them again with a new version.
const POCKETBASE = '0.40.6';
const MODULES = `
github.com/pocketbase/pocketbase | MIT | Copyright (c) 2022 - present, Gani Georgiev
github.com/asaskevich/govalidator | MIT | Copyright (c) 2014-2020 Alex Saskevich
github.com/disintegration/imaging | MIT | Copyright (c) 2012 Grigory Dryapak
github.com/dlclark/regexp2 | MIT | Copyright (c) Doug Clark
github.com/domodwyer/mailyak | MIT | Copyright (c) 2016 Dom Dwyer
github.com/dop251/base64dec | BSD-3-Clause | Copyright (c) 2023 Dmitry Panov; Copyright (c) 2009 The Go Authors
github.com/dop251/goja | MIT | Copyright (c) 2016 Dmitry Panov; Copyright (c) 2012 Robert Krimen; Copyright (C) 1998, 1999 by Lucent Technologies
github.com/dop251/goja_nodejs | MIT | Copyright (c) 2016 Dmitry Panov
github.com/dustin/go-humanize | MIT | Copyright (c) 2005-2008 Dustin Sallings
github.com/fatih/color | MIT | Copyright (c) 2013 Fatih Arslan
github.com/fsnotify/fsnotify | BSD-3-Clause | Copyright © 2012 The Go Authors; Copyright © fsnotify Authors
github.com/gabriel-vasile/mimetype | MIT | Copyright (c) 2018 Gabriel Vasile
github.com/ganigeorgiev/fexpr | BSD-3-Clause | Copyright (c) 2022-present, Gani Georgiev
github.com/go-sourcemap/sourcemap | BSD-2-Clause | Copyright (c) 2016 The github.com/go-sourcemap/sourcemap Contributors
github.com/golang-jwt/jwt | MIT | Copyright (c) 2012 Dave Grijalva; Copyright (c) 2021 golang-jwt maintainers
github.com/google/pprof | Apache-2.0 | Google Inc.
github.com/google/uuid | BSD-3-Clause | Copyright (c) 2009, 2014 Google Inc.
github.com/mattn/go-colorable | MIT | Copyright (c) 2016 Yasuhiro Matsumoto
github.com/mattn/go-isatty | MIT | Copyright (c) Yasuhiro MATSUMOTO
github.com/pocketbase/dbx | MIT | Copyright (c) 2016, Qiang Xue
github.com/pocketbase/ozzo-validation | MIT | Copyright (c) 2016, Qiang Xue
github.com/remyoudompheng/bigfft | BSD-3-Clause | Copyright (c) 2012 The Go Authors
github.com/spf13/cast | MIT | Copyright (c) 2014 Steve Francia
github.com/spf13/cobra | Apache-2.0 | The Cobra Authors
github.com/spf13/pflag | BSD-3-Clause | Copyright (c) 2012 Alex Ogier; Copyright (c) 2012 The Go Authors
Go, golang.org/x/crypto, image, net, oauth2, sync, sys, text | BSD-3-Clause | Copyright 2009 The Go Authors
modernc.org/libc | BSD-3-Clause | Copyright (c) 2017 The Libc Authors; with parts of musl (MIT), Copyright © 2005-2020 Rich Felker, et al.
modernc.org/mathutil | BSD-3-Clause | Copyright (c) 2014 The mathutil Authors; Copyright (c) 2014 The mersenne Authors
modernc.org/memory | BSD-3-Clause | Copyright (c) 2017 The Memory Authors; Copyright (c) 2009 The Go Authors; Copyright (c) 2011, Evan Shaw
modernc.org/sqlite | BSD-3-Clause | Copyright (c) 2017 The Sqlite Authors; with SQLite, in the public domain, and sqlite-vec (MIT), Copyright (c) 2024 Alex Garcia`;

/** The npm packages with code in what Vite builds. */
async function bundled() {
  const names = new Set();
  for (const configFile of ['vite.config.ts', 'vite.server.config.ts']) {
    const built = await build({ root, configFile: join(root, configFile), logLevel: 'error', build: { write: false } });
    for (const id of [built].flat().flatMap((b) => b.output).flatMap((o) => Object.keys(o.modules ?? {}))) {
      const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(id)?.[1];
      if (name) names.add(name);
    }
  }
  return [...names].sort();
}
const wrong = [];
const tidy = (line) => line.trim().replace(/\s*<[^>]*>|\s*\(https?:[^)]*\)/g, '').replace(/[.,]$/, '');
function describe(name) {
  const dir = join(root, 'node_modules', name);
  const { license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  if (!ALLOWED.includes(license)) wrong.push(`${name}: ${license}`);
  const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  // Yjs names its authors on the lines after.
  const words = file ? readFileSync(join(dir, file), 'utf8').replace(/^(\s*copyright.*\d)\s*\n\s*- /gim, '$1 ') : '';
  const lines = words.split('\n').filter((l) => /^\s*copyright\s*(\(c\)|©)/i.test(l)).map(tidy);
  if (!lines.length) wrong.push(`${name}: no copyright line found`);
  return { name, license, by: lines.join('; ') };
}

const packages = (await bundled()).map(describe);
if (POCKETBASE !== VERSION) wrong.push(`PocketBase is ${VERSION}, and the list of what is in it is for ${POCKETBASE}`);
const modules = MODULES.trim().split('\n').map((l) => { const [name, license, by] = l.split(' | '); return { name, license, by }; });
/** One line for each licence and holder, however many packages that is. */
function table(rows) {
  const groups = Map.groupBy(rows, (r) => `${r.license} | ${r.by}`);
  return ['| | Licence | |', '| --- | --- | --- |', ...[...groups].map(([key, of]) => `| ${of.map((r) => r.name).join(', ')} | ${key} |`)].join('\n');
}
const text = (name) => readFileSync(join(root, 'scripts/licences', `${name}.txt`), 'utf8').trim();

const out = `# Third-party software

Quill's own code, its icons and its list of emoji are under the [MIT licence](LICENSE). What it's built with and shipped with is listed here,
with the licences' texts at the end. All of them allow it to be passed on with Quill. \`npm run third-party\` writes this file.

## In the page and the server

${table(packages)}

\`marked\` also holds parts of Markdown, Copyright © 2004, John Gruber (BSD-3-Clause). KaTeX's **fonts** are under the
[SIL Open Font License 1.1](https://openfontlicense.org): Copyright (c) 2009-2010, Design Science, Inc.; Copyright (c) 2014-2018 Khan
Academy, with the Reserved Font Names KaTeX_Main and so on. They are shipped as they came.

## In the image

- **PocketBase ${VERSION}**, one program made of:

${table(modules)}

- **Node.js** (MIT), with what it's made with: \`/usr/local/LICENSE\` in the image.
- **Debian's packages**, from the image \`node:22-slim\`, each with its own licence, some of them the GPL: they are separate programs, and
  \`/usr/share/doc/*/copyright\` in the image has the terms. Their source is at [sources.debian.org](https://sources.debian.org).
- **Mozilla's list of certificate authorities** (MPL-2.0), as Node.js holds it: \`/etc/ssl/certs/ca-certificates.crt\`.

## The licences

${['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'OFL-1.1'].map((l) => `### ${l}\n\n\`\`\`text\n${text(l)}\n\`\`\``).join('\n\n')}

### Apache-2.0

At [apache.org/licenses/LICENSE-2.0](https://www.apache.org/licenses/LICENSE-2.0). A copy is in the image, at \`/usr/share/common-licenses/Apache-2.0\`.
`;
if (wrong.length) { console.error(wrong.join('\n')); process.exit(1); }
const path = join(root, 'THIRD_PARTY.md');
if (!process.argv.includes('--check')) writeFileSync(path, out);
else if (readFileSync(path, 'utf8') !== out) { console.error('THIRD_PARTY.md is out of date: run npm run third-party'); process.exit(1); }

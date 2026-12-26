// Downloads the pinned PocketBase, checks it and unpacks it: node pocketbase.mjs <folder> [amd64|arm64]
// Prints the path of the program. To move to another version, change it here with the checksums from its release page.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const VERSION = '0.40.6';
const SHA256 = {
  amd64: '0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f',
  arm64: 'd22c66ceb67ca92b7d767f36d826e848a276bcfa3c197ead20bf87c42208984f',
};

/** One file out of a zip archive. */
function unzip(zip, name) {
  let at = zip.readUInt32LE(zip.lastIndexOf(Buffer.from('PK\x05\x06')) + 16); // the central directory
  while (zip.readUInt32LE(at) === 0x02014b50) {
    const [nameSize, extraSize, noteSize] = [28, 30, 32].map((o) => zip.readUInt16LE(at + o));
    if (zip.toString('utf8', at + 46, at + 46 + nameSize) === name) {
      const start = zip.readUInt32LE(at + 42);
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
      const data = zip.subarray(from, from + zip.readUInt32LE(at + 20));
      return zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data;
    }
    at += 46 + nameSize + extraSize + noteSize;
  }
  throw new Error(`${name} is not in the archive`);
}

export async function getPocketBase(folder, arch = process.arch === 'x64' ? 'amd64' : process.arch) {
  if (!SHA256[arch]) throw new Error(`No PocketBase for ${arch}`);
  const program = join(folder, `pocketbase-${VERSION}-${arch}`);
  if (existsSync(program)) return program;
  const res = await fetch(`https://github.com/pocketbase/pocketbase/releases/download/v${VERSION}/pocketbase_${VERSION}_linux_${arch}.zip`);
  if (!res.ok) throw new Error(`Downloading PocketBase: ${res.status}`);
  const zip = Buffer.from(await res.arrayBuffer());
  const sum = createHash('sha256').update(zip).digest('hex');
  if (sum !== SHA256[arch]) throw new Error(`PocketBase ${VERSION} for ${arch} has the wrong checksum: ${sum}`);
  await mkdir(folder, { recursive: true });
  // Its own name for each process: tests that start together may all download it, and a file being written can't be run.
  const part = `${program}.${process.pid}.part`;
  await writeFile(part, unzip(zip, 'pocketbase'), { mode: 0o755 });
  await rename(part, program);
  return program;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await getPocketBase(process.argv[2] ?? '.', process.argv[3]));
}

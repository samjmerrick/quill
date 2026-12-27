// Puts the public webpage (website/) together in dist-website/, ready for any host of plain files.
//   WEBSITE_URL=https://quill.example DEMO_URL=https://demo.quill.example npm run build:website
// Without DEMO_URL the page has no "Try the demo"; without WEBSITE_URL it has no preview for links to it.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), out = join(root, 'dist-website');
const address = (name) => {
  if (!process.env[name]) return '';
  const url = new URL(process.env[name]);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error(`${name} must start with https://`);
  return url.href.replace(/\/$/, '').replaceAll('&', '&amp;').replaceAll('"', '&quot;');
};
const website = address('WEBSITE_URL'), demo = address('DEMO_URL');

rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'website'), out, { recursive: true });
rmSync(join(out, 'README.md'));
for (const name of ['board-light.png', 'whiteboard-light.png', 'social.png']) cpSync(join(root, 'docs/images', name), join(out, name));
cpSync(join(root, 'public/icon.svg'), join(out, 'icon.svg'));

const part = (html, name, value, word) => html.replace(new RegExp(`[ \\t]*<!--${name}-->\\n([^]*?)[ \\t]*<!--/${name}-->\\n`), (_, inside) => (value ? inside.replaceAll(word, () => value) : ''));
const html = part(part(readFileSync(join(out, 'index.html'), 'utf8'), 'address', website, 'WEBSITE_URL'), 'demo', demo, 'DEMO_URL');
if (/WEBSITE_URL|DEMO_URL/.test(html)) throw new Error('An address was left out of the page');
for (const [, file] of html.matchAll(/(?:src|href)="(?!https?:|#|\.\/")([^"]+)"/g)) if (!existsSync(join(out, file))) throw new Error(`The page asks for ${file}, which isn’t there`);
writeFileSync(join(out, 'index.html'), html);
console.log(`The webpage is in dist-website/${demo ? '' : ', without a link to the demo (DEMO_URL)'}${website ? '' : ', without its own address (WEBSITE_URL)'}.`);

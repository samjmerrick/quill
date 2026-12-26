// The names a release's image gets, for .github/workflows/ci.yml: node scripts/release-tags.mjs v1.2.3
// Always 1.2.3; 1.2 if no other 1.2.x is newer; latest if no other release is. Only for a commit that is on main.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const parts = (tag) => /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(tag)?.slice(1).map(Number);
const newer = (a, b) => a.map((n, i) => n - b[i]).find((d) => d) > 0;

export function imageTags(tag, all) {
  const v = parts(tag);
  if (!v) throw new Error(`${tag} isn’t a version such as v1.2.3`);
  const others = all.map(parts).filter(Boolean);
  const latest = !others.some((o) => newer(o, v));
  const newestPatch = !others.some((o) => o[0] === v[0] && o[1] === v[1] && newer(o, v));
  return { tags: [v.join('.'), ...(newestPatch ? [`${v[0]}.${v[1]}`] : []), ...(latest ? ['latest'] : [])], latest };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const tag = process.argv[2];
  try { git('merge-base', '--is-ancestor', tag, 'origin/main'); } catch { console.error(`${tag} isn’t on main.`); process.exit(1); }
  const { tags, latest } = imageTags(tag, git('tag', '--list', 'v*').split('\n'));
  console.log(`IMAGE_TAGS=${tags.join(' ')}\nIS_LATEST=${latest}`);
}

// A note is written out as Markdown for agents and downloads (src/lib/readable.ts). The rich editor (src/ui/editor.tsx) writes it out
// in its own style; this tidies it so a small edit makes a small change to the Markdown:
// a heading runs straight into its text, a bare link stays bare, and there are no runs of blank lines.

const FENCE = /^\s*(```|~~~)/;

export function tidyMarkdown(md: string): string {
  const out: string[] = [];
  let fenced = false;
  for (let line of md.replace(/\r\n?/g, '\n').split('\n')) {
    if (FENCE.test(line)) { fenced = !fenced; out.push(line); continue; }
    if (fenced) { out.push(line); continue; }
    line = line.replace(/\s+$/, '');
    if (/^(&nbsp;| )$/.test(line)) line = ''; // an empty paragraph
    line = line.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (all, text: string, href: string) => (text === href ? href : all));
    const prev = out[out.length - 1];
    if (!line && (prev === undefined || !prev || /^#{1,6}\s/.test(prev))) continue;
    out.push(line);
  }
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join('\n');
}

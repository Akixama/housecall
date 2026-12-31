// The part that makes him a doctor instead of a report.
//
// A patch is written to disk only when you sign it. Until then it exists as a diff you
// can read. Nothing is deleted, nothing is deployed, nothing is pushed, and the file is
// copied to runs/<id>/before/ first so any change can be put back exactly as it was.
import { readFile, writeFile, mkdir, copyFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

export class PatchError extends Error {}

// A path is only allowed if it really sits inside the folder you handed over. This is
// what stops a patch from reaching the rest of your computer.
export function inside(root, file) {
  const r = resolve(root), f = resolve(root, file);
  const rel = relative(r, f);
  if (!rel || rel.startsWith('..') || rel.startsWith(`..${sep}`) || resolve(r, rel) !== f) {
    throw new PatchError(`${file} is outside the folder you handed over`);
  }
  return f;
}

// A patch replaces one exact piece of text, once. If the text is not there, or is there
// twice, we refuse: it means he is looking at a different file than he thinks.
export function apply(source, { find, replace }) {
  if (typeof find !== 'string' || !find.length) throw new PatchError('the patch says nothing to find');
  if (typeof replace !== 'string') throw new PatchError('the patch says nothing to put there');
  if (find === replace) throw new PatchError('the patch changes nothing');
  const first = source.indexOf(find);
  if (first < 0) throw new PatchError('that text is not in the file');
  if (source.indexOf(find, first + 1) >= 0) throw new PatchError('that text is in the file more than once, so it is not clear which one to change');
  return source.slice(0, first) + replace + source.slice(first + find.length);
}

// A plain unified-looking diff, enough to read before signing.
export function diff(before, after, file) {
  const a = before.split('\n'), b = after.split('\n');
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  let bot = 0;
  while (bot < a.length - top && bot < b.length - top && a[a.length - 1 - bot] === b[b.length - 1 - bot]) bot++;
  const ctx = 2;
  const from = Math.max(0, top - ctx);
  const lines = [`--- ${file}`, `+++ ${file}`, `@@ line ${top + 1} @@`];
  for (let i = from; i < top; i++) lines.push(`  ${a[i]}`);
  for (let i = top; i < a.length - bot; i++) lines.push(`- ${a[i]}`);
  for (let i = top; i < b.length - bot; i++) lines.push(`+ ${b[i]}`);
  for (let i = a.length - bot; i < Math.min(a.length, a.length - bot + ctx); i++) lines.push(`  ${a[i]}`);
  return lines.join('\n');
}

// Works out what the patch would do, without touching anything.
export async function propose(root, { file, find, replace, why }) {
  const full = inside(root, file);
  let before;
  try { before = await readFile(full, 'utf8'); } catch { throw new PatchError(`cannot read ${file}`); }
  const after = apply(before, { find, replace });
  return { file, full, before, after, why, diff: diff(before, after, file), signed: false };
}

// Only called once you have signed. Keeps a copy of the original next to the run.
export async function sign(patch, runDir) {
  if (patch.signed) throw new PatchError('that patch is already in');
  const keep = join(runDir, 'before', patch.file.replaceAll(/[\\/]/g, '__'));
  await mkdir(join(runDir, 'before'), { recursive: true });
  await copyFile(patch.full, keep);
  await writeFile(patch.full, patch.after, 'utf8');
  patch.signed = true;
  patch.original = keep;
  return patch;
}

// Puts a signed patch back, exactly.
export async function revert(patch) {
  if (!patch.signed) throw new PatchError('that patch was never put in');
  await writeFile(patch.full, patch.before, 'utf8');
  patch.signed = false;
  return patch;
}

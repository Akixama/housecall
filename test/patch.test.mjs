import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inside, apply, diff, propose, sign, revert, PatchError } from '../lib/patch.mjs';

const site = `<p>Thanks, {name}</p>\n<p>bye</p>\n`;

async function folder() {
  const dir = await mkdtemp(join(tmpdir(), 'housecall-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'src', 'contact.astro'), site, 'utf8');
  return dir;
}

test('it refuses to touch anything outside the folder you handed over', async () => {
  const dir = await folder();
  for (const bad of ['../secrets.env', '../../etc/passwd', 'src/../../out.txt']) {
    assert.throws(() => inside(dir, bad), PatchError, `let through: ${bad}`);
  }
  assert.ok(inside(dir, 'src/contact.astro').endsWith('contact.astro'));
});

test('it refuses a patch that does not match the file', () => {
  assert.throws(() => apply(site, { find: 'not there', replace: 'x' }), /not in the file/);
  assert.throws(() => apply('a a', { find: 'a', replace: 'b' }), /more than once/);
  assert.throws(() => apply(site, { find: 'bye', replace: 'bye' }), /changes nothing/);
});

test('nothing is written until it is signed', async () => {
  const dir = await folder();
  const p = await propose(dir, { file: 'src/contact.astro', find: '{name}', replace: '{escape(name)}', why: 'XSS' });
  assert.equal(await readFile(p.full, 'utf8'), site, 'the file changed before signing');
  assert.match(p.diff, /- <p>Thanks, \{name\}<\/p>/);
  assert.match(p.diff, /\+ <p>Thanks, \{escape\(name\)\}<\/p>/);

  await sign(p, dir);
  assert.match(await readFile(p.full, 'utf8'), /escape\(name\)/);
  assert.equal(await readFile(p.original, 'utf8'), site, 'the original was not kept');
});

test('a signed patch can be put back exactly', async () => {
  const dir = await folder();
  const p = await propose(dir, { file: 'src/contact.astro', find: '{name}', replace: '{escape(name)}' });
  await sign(p, dir);
  await revert(p);
  assert.equal(await readFile(p.full, 'utf8'), site);
});

test('the diff shows the line it changes', () => {
  const d = diff('a\nb\nc\n', 'a\nB\nc\n', 'f.js');
  assert.match(d, /@@ line 2 @@/);
  assert.match(d, /- b/);
  assert.match(d, /\+ B/);
});

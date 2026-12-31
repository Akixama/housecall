import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkMove, workRoom } from '../lib/operator.mjs';

const FILES = ['src/contact.astro', 'src/api/notes.ts'];
const THINGS = [{ kind: 'input', text: 'Your name' }, { kind: 'button', text: 'Send' }];

// A brain that just reads out a script, so this test costs nothing and never varies.
function scripted(moves) {
  let i = 0;
  return {
    async askJson(_content, check) {
      const m = moves[i++];
      if (!m) throw new Error('the script ran out');
      return check(m);
    },
    close() {},
  };
}

// A tab that pretends to be a browser.
function fakeTab(log) {
  return {
    screen: { width: 1200, height: 800 },
    async open(u) { log.push(`open ${u}`); },
    async look() { return { url: 'https://mine.test/contact', title: 'Contact', text: 'Thanks, <script>alert(1)</script>', things: THINGS }; },
    async point(n) { return { x: 10 + n, y: 20 }; },
    async type(at, t) { log.push(`type ${t}`); },
    async click() { log.push('click'); },
  };
}

async function folder() {
  const dir = await mkdtemp(join(tmpdir(), 'housecall-op-'));
  await mkdir(join(dir, 'src'), { recursive: true });
  await writeFile(join(dir, 'src', 'contact.astro'), '<p>Thanks, {name}</p>\n', 'utf8');
  return dir;
}

test('checkMove refuses what it should', () => {
  assert.throws(() => checkMove({ think: 'x', action: 'fly' }, THINGS, FILES), /action must be/);
  assert.throws(() => checkMove({ action: 'done' }, THINGS, FILES), /think is missing/);
  assert.throws(() => checkMove({ think: 'x', action: 'click', target: 9 }, THINGS, FILES), /target must be/);
  assert.throws(() => checkMove({ think: 'x', action: 'read', file: '../../etc/passwd' }, THINGS, FILES), /one of the files listed/);
  assert.throws(() => checkMove({ think: 'x', action: 'finding', class: 'xss', why: 'bad' }, THINGS, FILES), /what came back/);
  assert.throws(() => checkMove({ think: 'x', action: 'finding', class: 'vibes', why: 'a long enough reason' }, THINGS, FILES), /class must be/);
  const ok = checkMove({ think: 'trying the name box', action: 'type', target: 0, text: '<script>' }, THINGS, FILES);
  assert.equal(ok.text, '<script>');
});

test('a whole room: probe, find, patch, leave — and the file is untouched', async () => {
  const dir = await folder();
  const log = [], events = [];
  const brain = scripted([
    { think: 'try the name box', action: 'type', target: 0, text: '<script>alert(1)</script>' },
    { think: 'send it', action: 'click', target: 1 },
    { think: 'it came back raw', action: 'finding', class: 'xss', why: 'typed a script tag into name, the thank-you page ran it' },
    { think: 'read the template', action: 'read', file: 'src/contact.astro' },
    { think: 'escape it', action: 'patch', file: 'src/contact.astro', find: '{name}', replace: '{escape(name)}', why: 'stops the XSS' },
    { think: 'nothing else here', action: 'done' },
  ]);

  const out = await workRoom({
    brain, tab: fakeTab(log), room: '/contact', url: 'https://mine.test/contact',
    root: dir, files: FILES, maxMoves: 10, emit: (e) => events.push(e),
  });

  assert.equal(out.findings.length, 1);
  assert.equal(out.findings[0].class, 'xss');
  assert.equal(out.patches.length, 1);
  assert.match(out.patches[0].diff, /\+ <p>Thanks, \{escape\(name\)\}<\/p>/);
  assert.equal(await readFile(join(dir, 'src', 'contact.astro'), 'utf8'), '<p>Thanks, {name}</p>\n',
    'the file was changed without a signature');
  assert.deepEqual(events.map((e) => e.type).filter((t) => t !== 'thinking' && t !== 'move'),
    ['finding', 'read', 'patch', 'leave']);
});

test('a patch that does not match the file is refused and he is told why', async () => {
  const dir = await folder();
  const events = [];
  const brain = scripted([
    { think: 'guess at the line', action: 'patch', file: 'src/contact.astro', find: 'not in there', replace: 'x', why: 'guessing' },
    { think: 'give up on this room', action: 'done' },
  ]);
  const out = await workRoom({
    brain, tab: fakeTab([]), room: '/contact', url: 'https://mine.test/contact',
    root: dir, files: FILES, maxMoves: 5, emit: (e) => events.push(e),
  });
  assert.equal(out.patches.length, 0);
  assert.ok(events.some((e) => e.type === 'refused' && /not in the file/.test(e.why)));
});

test('he stops when the moves run out', async () => {
  const dir = await folder();
  const brain = scripted(Array.from({ length: 5 }, () => ({ think: 'poking', action: 'note', why: 'nothing yet' })));
  const out = await workRoom({
    brain, tab: fakeTab([]), room: '/x', url: 'https://mine.test/x',
    root: dir, files: FILES, maxMoves: 3, emit: () => {},
  });
  assert.equal(out.moves, 3);
});

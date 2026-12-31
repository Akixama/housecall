// One visit, from scouting the site to patches waiting for a signature.
// Holds everything the board draws, and streams each event as it happens.
import { randomUUID } from 'node:crypto';
import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { scout } from './scout.mjs';
import { qubo, quantumPick } from './quantum.mjs';
import { Browser } from './browser.mjs';
import { visit } from './operator.mjs';
import { sign, revert } from './patch.mjs';
import { cleanUrl } from './url.mjs';

export const RUNS = join(process.cwd(), 'runs');
const CODE = /\.(m?[jt]sx?|astro|svelte|vue|py|rb|php|go|rs|java|cs|html|hbs|ejs|njk|liquid|sql|json|ya?ml|toml|env\.example)$/i;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.astro', '.svelte-kit', 'coverage', 'vendor', 'runs']);

// Every code file in the folder, as paths relative to it.
export async function codeFiles(root, max = 1500) {
  const out = [];
  const walk = async (dir) => {
    if (out.length >= max) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= max) return;
      if (e.name.startsWith('.') && e.name !== '.env.example') continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name)) await walk(full); }
      else if (CODE.test(e.name)) out.push(relative(root, full).replaceAll('\\', '/'));
    }
  };
  await walk(root);
  return out.sort();
}

export class Run {
  constructor({ site, root, budget = 4, maxMoves = 12 }) {
    this.id = randomUUID().slice(0, 12);
    this.site = cleanUrl(site);
    this.root = root;
    this.budget = Math.max(1, Math.min(10, Number(budget) || 4));
    this.maxMoves = maxMoves;
    this.started = Date.now();
    this.events = [];
    this.watchers = new Set();
    this.patches = [];
    this.findings = [];
    this.rooms = [];
    this.over = false;
    this.stopper = new AbortController();
  }

  emit(e) {
    const ev = { ...e, t: Date.now() - this.started };
    // Live browser frames are heavy and only matter in the moment, so they go straight to
    // whoever is watching and are never stored or replayed.
    if (e.type !== 'frame') this.events.push(ev);
    for (const w of this.watchers) { try { w(ev); } catch { /* a watcher closing mid-write */ } }
  }

  // The latest page picture, so a watcher that joins late sees something at once.
  frame(data) { this.lastFrame = data; this.emit({ type: 'frame', data }); }

  stop() { this.stopper.abort(); }

  async go() {
    let browser;
    try {
      this.emit({ type: 'phase', phase: 'scouting', site: this.site });
      const files = await codeFiles(this.root);
      this.files = files;
      this.emit({ type: 'files', count: files.length });

      const s = await scout(this.site, { pages: 30 });
      this.allRoutes = s.routes;
      this.emit({ type: 'scouted', fetched: s.fetched, failed: s.failed, routes: s.routes.map(({ name, score, forms, inputs, params }) => ({ name, score, forms, inputs, params })) });

      this.emit({ type: 'phase', phase: 'choosing' });
      const shortlist = s.routes.slice(0, 14);
      const pick = quantumPick(qubo(shortlist, Math.min(this.budget, shortlist.length)));
      this.pick = pick;
      this.rooms = shortlist.filter((r) => pick.chosen.includes(r.name));
      this.emit({ type: 'chosen', engine: pick.engine, qubits: pick.qubits ?? null, circuits: pick.circuits ?? null,
        gates: pick.gates ?? null, states: pick.states ?? null, rooms: pick.chosen });

      this.emit({ type: 'phase', phase: 'walking' });
      browser = await Browser.launch();
      // He only ever visits the one site the person handed over, and they own it, so
      // everything is "mine" — the browser's send-blocking is off for his own site.
      // Throttle the live frames: the browser fires faster than the board needs.
      let lastShot = 0;
      const tab = await browser.tab('computer', () => true, (data) => {
        const now = Date.now();
        if (now - lastShot > 250) { lastShot = now; this.frame(data); }
      });
      const out = await visit({
        site: this.site, root: this.root, files, rooms: this.rooms, tab,
        maxMoves: this.maxMoves, emit: (e) => this.emit(e), signal: this.stopper.signal,
      });
      this.findings = out.findings;
      this.patches = out.patches;
      this.emit({ type: 'phase', phase: 'waiting', findings: out.findings.length, patches: out.patches.length });
    } catch (e) {
      this.emit({ type: 'broke', why: String(e?.message ?? e) });
    } finally {
      await browser?.close().catch(() => {});
      this.over = true;
      this.emit({ type: 'over' });
      await this.save().catch(() => {});
    }
    return this;
  }

  // Signing is the only thing that writes to your code.
  async signPatch(i) {
    const p = this.patches[i];
    if (!p) throw new Error('no such patch');
    const dir = join(RUNS, this.id);
    await mkdir(dir, { recursive: true });
    await sign(p, dir);
    this.emit({ type: 'signed', i, file: p.file });
    await this.save().catch(() => {});
    return p;
  }

  async revertPatch(i) {
    const p = this.patches[i];
    if (!p) throw new Error('no such patch');
    await revert(p);
    this.emit({ type: 'reverted', i, file: p.file });
    await this.save().catch(() => {});
    return p;
  }

  state() {
    return {
      id: this.id, site: this.site, root: this.root, over: this.over,
      rooms: this.rooms.map((r) => ({ name: r.name, score: r.score })),
      findings: this.findings,
      patches: this.patches.map((p, i) => ({ i, file: p.file, why: p.why, diff: p.diff, signed: p.signed })),
      pick: this.pick ?? null,
    };
  }

  async save() {
    const dir = join(RUNS, this.id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'run.json'), JSON.stringify({ ...this.state(), events: this.events }, null, 2));
  }
}

// One long-lived `claude` process per visitor, so each keeps its own memory of the visit.
import { polite } from './browser.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';

// Strangers' visits on a hosted copy are paid for by the call, so they get the cheap model.
export const MODEL = process.env.HOUSECALL_MODEL || (process.env.HOUSECALL_PUBLIC ? 'claude-haiku-5-5' : 'claude-sonnet-5-6');
// When a visitor's turn is refused for being a "cybersecurity" topic (they poke at the site on
// purpose), retry on a heavier model instead of breaking. Once anyone trips it, the rest of the
// run stays on the fallback too.
const FALLBACK_MODEL = process.env.HOUSECALL_FALLBACK_MODEL || 'claude-opus-4-8';
let CURRENT_MODEL = MODEL;
const effortFor = (model) => process.env.HOUSECALL_EFFORT || (/haiku/.test(model) ? 'high' : 'medium');
const isSafetyRefusal = (m) =>
  /safety measures|cybersecurity|cyber verification|cyber safeguards|flagged this message/i.test(String(m ?? ''));
// Tests swap the real model for a scripted stand-in. The page says so whenever this is set.
export const SCRIPTED = Boolean(process.env.HOUSECALL_BRAIN_SCRIPT);

// What the real model has cost since the server started, in dollars at API prices.
export const spent = { usd: 0 };

export class BrainError extends Error {}

function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')) delete env[k];
  return env;
}

export class Brain {
  constructor(system) {
    this.system = system;
    this.history = []; // every user turn, so a respawn on the fallback model can replay the visit
    this.model = CURRENT_MODEL;
    this.waiting = null;
    this.start();
  }

  start() {
    this.stderr = '';
    this.cost = 0; // per-process running total; spent.usd keeps the real sum across respawns
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--model', this.model, '--effort', effortFor(this.model), '--tools', '', '--safe-mode', '--strict-mcp-config',
      '--no-session-persistence', '--system-prompt', this.system];
    const [cmd, argv] = SCRIPTED
      ? [process.execPath, [process.env.HOUSECALL_BRAIN_SCRIPT, this.system]]
      : ['claude', args];
    const proc = spawn(cmd, argv, { cwd: tmpdir(), env: cleanEnv(), windowsHide: true });
    this.proc = proc;
    polite(proc);
    // Each handler ignores a process we have already replaced, so a deliberate respawn never fails us.
    proc.on('error', (e) => { if (this.proc === proc) this.fail(new BrainError(
      e.code === 'ENOENT' ? 'Claude Code is not installed on this computer. The README says how to get it' : e.message)); });
    proc.on('exit', (code) => { if (this.proc === proc) this.fail(new BrainError(
      `Claude stopped (code ${code}) ${this.stderr.trim().slice(-300)}`.trim())); });
    proc.stdin.on('error', (e) => { if (this.proc === proc) this.fail(new BrainError(e.message)); });
    proc.stderr.on('data', (d) => { if (this.proc === proc) this.stderr = (this.stderr + d).slice(-2000); });
    createInterface({ input: proc.stdout }).on('line', (line) => { if (this.proc === proc) this.read(line); });
  }

  read(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { this.stderr += line + '\n'; return; }
    if (msg.type !== 'result') return;
    if (msg.total_cost_usd > this.cost) { spent.usd += msg.total_cost_usd - this.cost; this.cost = msg.total_cost_usd; }
    if (msg.is_error) this.fail(new BrainError(msg.result || msg.subtype || 'Claude returned an error'));
    else this.settle('resolve', msg.result ?? '');
  }

  settle(how, value) {
    const w = this.waiting;
    if (!w) return;
    this.waiting = null;
    clearTimeout(w.timer);
    w[how](value);
  }

  fail(err) {
    // A safety refusal on the cheap model isn't the end: switch the whole run up to the fallback
    // model and replay this visit on it, so the family keeps poking instead of breaking.
    if (this.waiting && !this.recovering && this.model !== FALLBACK_MODEL && isSafetyRefusal(err.message)) {
      this.recover();
      return;
    }
    this.dead ??= err;
    this.settle('reject', err);
  }

  async recover() {
    this.recovering = true;
    const w = this.waiting;
    this.waiting = null;
    if (w) clearTimeout(w.timer);
    this.dead = null;
    CURRENT_MODEL = this.model = FALLBACK_MODEL; // sticky: later brains and turns use it too
    this.kill();
    this.start();
    try {
      const hist = this.history;
      this.history = [];
      let result = '';
      for (const content of hist) result = await this.ask(content);
      w?.resolve(result);
    } catch (e) {
      const err = e instanceof BrainError ? e : new BrainError(String(e?.message ?? e));
      this.dead ??= err;
      w?.reject(err);
    } finally {
      this.recovering = false;
    }
  }

  kill() { const p = this.proc; this.proc = null; try { p?.kill(); } catch { /* already gone */ } }

  ask(content) {
    if (this.dead) return Promise.reject(this.dead);
    this.history.push(content);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new BrainError('Claude took longer than 2 minutes to answer')), 120_000);
      this.waiting = { resolve, reject, timer };
      this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
    });
  }

  // Asks for JSON, checks it, and gives the model one chance to correct itself.
  async askJson(content, check) {
    let reply = await this.ask(content);
    for (let tries = 0; ; tries++) {
      try { return check(parseJson(reply)); } catch (e) {
        if (tries === 1) throw new BrainError(`Claude's answer could not be used: ${e.message}`);
        reply = await this.ask([{ type: 'text', text: `That answer could not be used: ${e.message}. Send only the corrected JSON object.` }]);
      }
    }
  }

  close() { this.dead ??= new BrainError('stopped'); this.settle('reject', this.dead); this.kill(); }
}

export function parseJson(s) {
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON object found');
  return JSON.parse(s.slice(a, b + 1));
}

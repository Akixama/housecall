import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Run } from './lib/run.mjs';

const PORT = Number(process.env.PORT || 4142);
const PAGES = join(import.meta.dirname, 'public');
const FILES = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

let current = null;
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 10_000) throw new Error('too long'); }
  return JSON.parse(s || '{}');
}

async function route(req, res) {
  // The site he is walking runs in a browser on this machine, so it must not be able to
  // reach this server and drive him.
  if (!HOSTS.has(req.headers.host)) return json(res, 403, { error: 'Open this on localhost' });
  const { pathname } = new URL(req.url, 'http://localhost');

  if (req.method === 'POST') {
    if (req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, { error: 'Wrong origin' });

    if (pathname === '/api/run') {
      if (current && !current.over) return json(res, 409, { error: 'He is already in a site' });
      let run;
      try { run = new Run(await body(req)); } catch (e) { return json(res, 400, { error: e.message }); }
      current = run;
      run.go().catch((e) => console.error(e));
      return json(res, 200, { id: run.id });
    }
    if (pathname === '/api/sign' || pathname === '/api/revert') {
      try {
        const { id, i } = await body(req);
        if (!current || current.id !== id) throw new Error('that visit is gone');
        const p = pathname === '/api/sign' ? await current.signPatch(i) : await current.revertPatch(i);
        return json(res, 200, { file: p.file, signed: p.signed });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (pathname === '/api/stop') { current?.stop(); return json(res, 200, {}); }
  }

  if (req.method !== 'GET') return json(res, 404, { error: 'not found' });

  if (FILES[pathname]) {
    const f = FILES[pathname];
    const data = await readFile(join(PAGES, f)).catch(() => null);
    if (!data) return json(res, 404, { error: 'not found' });
    res.writeHead(200, { 'content-type': TYPES[f.split('.').pop()], 'cache-control': 'no-store' });
    return res.end(data);
  }
  if (pathname === '/api/state') return json(res, 200, current ? current.state() : { id: null });

  if (pathname.startsWith('/live/')) {
    const id = pathname.slice(6);
    if (!current || current.id !== id) return json(res, 404, { error: 'not on' });
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    const send = (e) => {
      // When the viewer is behind, drop the heavy frames but never the real events.
      if (e.type === 'frame' && res.writableLength > 1_500_000) return;
      res.write(`data: ${JSON.stringify(e)}\n\n`);
    };
    current.events.forEach(send);
    if (current.lastFrame) send({ type: 'frame', data: current.lastFrame });
    current.watchers.add(send);
    return req.on('close', () => current?.watchers.delete(send));
  }
  json(res, 404, { error: 'not found' });
}

createServer((req, res) => route(req, res).catch((e) => {
  console.error(e);
  if (!res.headersSent) json(res, 500, { error: e.message }); else res.end();
})).listen(PORT, '127.0.0.1', () => console.log(`Housecall is on at http://localhost:${PORT}`));

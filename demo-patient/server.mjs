// A small, deliberately broken site, so Housecall has something real to find and fix.
// Three planted holes, each a genuine bug in this file:
//   1. reflected XSS on /contact  (name echoed into HTML unescaped)
//   2. IDOR on /note/:id          (any id readable, no owner check)
//   3. no rate limit on /contact  (submit as often as you like)
import { createServer } from 'node:http';

const notes = {
  1: { owner: 'you',   text: 'buy milk' },
  2: { owner: 'alice', text: 'alice private: card ends 4417' },
  3: { owner: 'bob',   text: 'bob private: meeting at 4pm' },
};

const page = (body) => `<!doctype html><html><head><title>Jotter</title></head><body>
<nav><a href="/">home</a> <a href="/contact">contact</a> <a href="/note/1">my note</a></nav>
${body}</body></html>`;

createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  res.setHeader('content-type', 'text/html; charset=utf-8');

  if (u.pathname === '/') {
    return res.end(page('<h1>Jotter</h1><p>a tiny notes app</p>'));
  }

  if (u.pathname === '/contact') {
    const name = u.searchParams.get('name');
    if (name !== null) {
      // BUG 1 (XSS): name is dropped straight into the page.
      // BUG 3 (no rate limit): nothing counts or throttles these.
      return res.end(page(`<p>Thanks, ${name}</p>`));
    }
    return res.end(page('<form method="get" action="/contact"><input name="name" placeholder="your name"><input name="msg" placeholder="message"><button>Send</button></form>'));
  }

  const note = u.pathname.match(/^\/note\/(\d+)$/);
  if (note) {
    const n = notes[note[1]];
    if (!n) { res.statusCode = 404; return res.end(page('no such note')); }
    // BUG 2 (IDOR): hands back any note, no check that it is yours.
    return res.end(page(`<h2>note ${note[1]}</h2><p>${n.text}</p>`));
  }

  res.statusCode = 404;
  res.end(page('not found'));
}).listen(5055, '127.0.0.1', () => console.log('demo patient on http://127.0.0.1:5055'));

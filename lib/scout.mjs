// Reads a real site and turns it into the problem the circuit solves.
//
// It fetches pages, follows links on the same host, and writes down what each route
// actually holds: forms, text inputs, query strings, ids in the path, API endpoints.
// Those become the score — how likely the route is to be hiding something — and the
// overlap between routes, which is what makes the choice hard.
//
// It only reads. Nothing is submitted, nothing is changed.

const UA = 'Housecall (site owner tool)';

const strip = (u) => { const x = new URL(u); x.hash = ''; return x; };

// Hrefs in HTML carry entities (&amp; for &). Decode the common ones before parsing a URL,
// or the query keys come out wrong (a param named "amp;symbol" instead of "symbol").
const unentity = (s) => s.replace(/&amp;/g, '&').replace(/&#38;/g, '&').replace(/&#x26;/gi, '&');

// Routes that differ only by an id are the same route. /notes/8 and /notes/9 → /notes/:id
export function template(pathname) {
  return pathname
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:uuid')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/:hash')
    .replace(/\/+$/, '') || '/';
}

// What the page gives us to play with.
export function readPage(html, url) {
  const u = new URL(url);
  const forms = [...html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)].map((m) => m[0]);
  const inputs = [...html.matchAll(/<(input|textarea)\b[^>]*>/gi)].map((m) => m[0]);
  const typed = inputs.filter((i) => !/type\s*=\s*["']?(hidden|submit|button|image|checkbox|radio)/i.test(i));
  const uploads = inputs.filter((i) => /type\s*=\s*["']?file/i.test(i));
  const params = [...u.searchParams.keys()];
  const links = [...html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)].map((m) => unentity(m[1]));
  return { forms: forms.length, inputs: typed.length, uploads: uploads.length, params, links };
}

// How interesting a route looks. Nothing clever, just what has historically broken.
export function score(route) {
  let s = 0.05;                                        // every page is worth a glance
  if (route.inputs) s += Math.min(0.45, 0.18 * route.inputs);
  if (route.forms) s += 0.2;
  if (route.uploads) s += 0.25;
  if (route.params.length) s += Math.min(0.25, 0.12 * route.params.length);
  if (/:id|:uuid|:hash/.test(route.name)) s += 0.35;   // someone else's thing, by number
  if (/\/api(\/|$)|\.json$/.test(route.name)) s += 0.3;
  if (/login|signin|signup|register|account|admin|reset|password/i.test(route.name)) s += 0.3;
  if (/logout|feed\.xml|sitemap|robots\.txt$/i.test(route.name)) s -= 0.1;
  return Math.max(0.02, Math.min(1, +s.toFixed(3)));
}

// Two routes overlap when walking one teaches you most of what the other would.
export function overlaps(routes) {
  for (const a of routes) {
    a.overlap = {};
    for (const b of routes) {
      if (a === b) continue;
      let o = 0;
      const sa = a.name.split('/').filter(Boolean), sb = b.name.split('/').filter(Boolean);
      const shared = sa.filter((p, i) => sb[i] === p).length;
      if (shared) o += 0.35 * (shared / Math.max(sa.length, sb.length));   // same part of the site
      if (a.forms && b.forms && a.inputs === b.inputs) o += 0.4;           // the same form again
      if (a.params.length && b.params.length &&
          a.params.join() === b.params.join()) o += 0.3;                   // the same query shape
      if (o > 0.05) a.overlap[b.name] = +Math.min(0.95, o).toFixed(3);
    }
  }
  return routes;
}

// Walks the site. Returns one entry per route template, not per page.
export async function scout(start, { pages = 40, timeout = 8000, fetcher = fetch } = {}) {
  const origin = new URL(start).origin;
  const queue = [strip(start).href];
  const seen = new Set(queue);
  const byRoute = new Map();
  let fetched = 0, failed = 0;

  while (queue.length && fetched < pages) {
    const url = queue.shift();
    let res, html;
    try {
      const ac = AbortSignal.timeout(timeout);
      res = await fetcher(url, { headers: { 'user-agent': UA, accept: 'text/html,*/*' }, signal: ac, redirect: 'follow' });
      html = (res.headers.get('content-type') || '').includes('html') ? await res.text() : '';
    } catch { failed++; continue; }
    fetched++;

    const u = new URL(url);
    const page = readPage(html, url);
    const name = template(u.pathname);
    const r = byRoute.get(name) ?? { name, pages: 0, forms: 0, inputs: 0, uploads: 0, params: [], status: res.status };
    r.pages++;
    r.forms = Math.max(r.forms, page.forms);
    r.inputs = Math.max(r.inputs, page.inputs);
    r.uploads = Math.max(r.uploads, page.uploads);
    for (const p of page.params) if (!r.params.includes(p)) r.params.push(p);
    byRoute.set(name, r);

    for (const href of page.links) {
      let next;
      try { next = strip(new URL(href, url)); } catch { continue; }
      if (next.origin !== origin || seen.has(next.href)) continue;
      if (/\.(png|jpe?g|gif|svg|webp|avif|ico|css|js|woff2?|pdf|zip|mp4)$/i.test(next.pathname)) continue;
      seen.add(next.href);
      queue.push(next.href);
    }
  }

  const routes = overlaps([...byRoute.values()]);
  for (const r of routes) r.score = score(r);
  routes.sort((a, b) => b.score - a.score);
  return { origin, fetched, failed, found: seen.size, routes };
}

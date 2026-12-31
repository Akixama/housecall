// These run inside the visited page.

// Lists what can be pressed on the visible screen, and which of those would really submit something.
export const LOOK = `(() => {
  const W = innerWidth, H = innerHeight, found = [];
  const PRESS = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[onclick],[contenteditable=true]';
  const all = [];
  const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.matches(PRESS)) all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
  walk(document);
  const label = (e) => {
    const s = e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].innerText) || e.placeholder
      || (/^(submit|button|reset)$/.test(e.type) && e.value) || e.innerText || e.title || (e.querySelector && e.querySelector('img[alt]') || {}).alt || e.name || '';
    return s.replace(/\\s+/g, ' ').trim().slice(0, 80);
  };
  const finalStep = (e, text) => {
    if (/^(continue|sign (in|up)|log ?in) with |^connect( your)? wallet|^(place|confirm|complete) (your )?(order|purchase|payment|booking)|^pay\\b/i.test(text)) return true;
    const form = e.form || e.closest('form');
    const sends = e.type === 'submit' || e.type === 'image';
    if (form && sends) {
      if (form.querySelector('input[type=password],input[type=email],input[type=tel],input[autocomplete^=cc-],textarea')) return true;
      if ((form.getAttribute('method') || 'get').toLowerCase() === 'post') return true;
    }
    return /^(sign up|create (an |my |your )?account|subscribe|join( the)? wait ?list|register|send( message)?|submit|delete)\\b/i.test(text)
      && e.tagName !== 'A' && !!document.querySelector('input[type=email],input[type=password],input[type=tel],textarea');
  };
  // Would pressing Enter in this field send something to the site's owner?
  const entersFinal = (e) => {
    if (e.matches('textarea,input[type=email],input[type=password],input[type=tel],input[autocomplete^=cc-]')) return true;
    return !!e.form && (e.form.method === 'post' || !!e.form.querySelector('input[type=password],input[type=email],input[type=tel],input[autocomplete^=cc-],textarea'));
  };
  for (const e of all) {
    if (found.length >= 200) break;
    if (e.disabled || e.type === 'hidden') continue;
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 4 || r.top > H - 4 || r.right < 4 || r.left > W - 4) continue;
    const x = (Math.max(r.left, 0) + Math.min(r.right, W)) / 2, y = (Math.max(r.top, 0) + Math.min(r.bottom, H)) / 2;
    const hit = e.getRootNode().elementFromPoint(x, y);
    if (!hit || !(e.contains(hit) || hit.contains(e) && hit.closest('label'))) continue;
    const text = label(e);
    const options = e.tagName === 'SELECT' ? [...e.options].filter((o) => !o.disabled).slice(0, 40).map((o) => o.label.trim()) : null;
    found.push({ e, options, enter: entersFinal(e), kind: options ? 'dropdown' : e.matches('input,textarea,select,[contenteditable=true]') ? (e.type || 'text box') + ' field' : e.tagName === 'A' ? 'link' : 'button',
      text: options ? (e.getAttribute('aria-label') || (e.labels[0] && [...e.labels[0].childNodes].filter((n) => n !== e).map((n) => n.textContent).join(' ').trim()) || e.name || 'dropdown').slice(0, 80) : text,
      chosen: options && e.selectedOptions[0] ? e.selectedOptions[0].label.trim() : null, final: finalStep(e, text) });
  }
  window.__crowdHelp = { PRESS, label, finalStep, entersFinal };
  window.__crowd = found.map((f) => f.e);
  window.__crowdFinal = found.map((f) => f.final);
  window.__crowdEnter = found.map((f) => f.enter);
  const words = [], tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let size = 0;
  while (tw.nextNode() && size < 8000) {
    const s = tw.currentNode.data.replace(/\\s+/g, ' ').trim(), p = tw.currentNode.parentElement;
    if (!s || !p || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName)) continue;
    const r = p.getBoundingClientRect();
    if (r.bottom < 0 || r.top > H || !r.width || !p.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    words.push(s); size += s.length;
  }
  const playing = [...document.querySelectorAll('video,audio')].filter((m) => !m.paused && !m.ended).slice(0, 4)
    .map((m) => m.tagName.toLowerCase() + (m.muted || !m.volume ? ' with the sound off' : ' with sound'));
  const tall = document.scrollingElement.scrollHeight;
  return { url: location.href, title: document.title, text: words.join('\\n'), playing,
    things: found.map(({ kind, text, final, options, chosen }) => ({ kind, text, final, options, chosen })),
    below: Math.max(0, Math.round((tall - scrollY - H) / H * 10) / 10), above: Math.round(scrollY / H * 10) / 10 };
})()`;

export const POINT = `(n) => {
  const e = window.__crowd && window.__crowd[n];
  if (!e || !e.isConnected) return null;
  let r = e.getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) { e.scrollIntoView({ block: 'center', behavior: 'instant' }); r = e.getBoundingClientRect(); }
  const mid = (a, b, max) => (Math.max(a, 0) + Math.min(b, max)) / 2;
  return { x: mid(r.left, r.right, innerWidth), y: mid(r.top, r.bottom, innerHeight), final: !!window.__crowdFinal[n], enterFinal: !!window.__crowdEnter[n] };
}`;

// What is under a spot on the screen, for pressing things that are not in the list.
export const AT = `(x, y) => {
  const h = window.__crowdHelp;
  if (!h) return null;
  let e = document.elementFromPoint(x, y), inner;
  while (e && e.shadowRoot && (inner = e.shadowRoot.elementFromPoint(x, y)) && inner !== e) e = inner;
  if (!e) return { x, y, label: '', final: false, enterFinal: false, frame: null };
  const captcha = !!e.closest('.cf-turnstile,[class*=captcha i],[id*=captcha i],[id*=turnstile i]') || (e.tagName === 'IFRAME' && /captcha|turnstile|challenges.cloudflare/i.test(e.src + e.title));
  const p = e.closest(h.PRESS), text = p ? h.label(p) : '';
  return { x, y, label: text, final: !!p && h.finalStep(p, text), enterFinal: !!p && p.matches('input,textarea') && h.entersFinal(p),
    frame: captcha ? 'captcha' : e.tagName === 'IFRAME' ? 'frame' : null };
}`;

// Would Enter or Space send something from where the cursor is now?
export const ACTIVE = `() => {
  const h = window.__crowdHelp;
  let e = document.activeElement;
  while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement;
  if (!h || !e || e === document.body) return false;
  return e.tagName === 'IFRAME' || (e.matches('input:not([type=submit],[type=button]),textarea') ? h.entersFinal(e) : h.finalStep(e, h.label(e)));
}`;

// The browser's own dropdown list never shows up in the picture, so options are chosen directly.
export const CHOOSE = `(n, label) => {
  const e = window.__crowd && window.__crowd[n];
  if (!e || e.tagName !== 'SELECT') return false;
  const o = [...e.options].find((x) => !x.disabled && x.label.trim() === label);
  if (!o) return false;
  e.focus();
  o.selected = true;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}`;

// Keeps a visit in one tab, because each visitor only has one window to show.
export const TAME = `
  addEventListener('click', (ev) => {
    const a = ev.composedPath().find((e) => e.tagName === 'A');
    if (!a) return;
    if (/^(mailto|tel|sms):/i.test(a.getAttribute('href') || '')) ev.preventDefault();
    a.removeAttribute('target');
  }, true);
  window.open = (u) => { if (u) location.href = u; return null; };`;

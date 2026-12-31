const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const mk = (n, a, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };
const txt = (p, x, y, s, f, sz) => { const t = mk('text', { x, y, fill: f || '#8b909b', 'font-family': 'ui-monospace,Menlo,monospace', 'font-size': sz || 11 }, p); t.textContent = s; return t; };
const esc = (s) => String(s ?? '');

const PAL = { h: '#17181d', s: '#c08356', d: '#9c6740', e: '#0a0a0c', j: '#39404f', J: '#2a303c', r: '#ff5a52', t: '#1e222a', b: '#0e1116', k: '#0b0d11' };
const MAN = ['....hhhhhh....', '..hhhhhhhhhh..', '.hhhhhhhhhhhh.', '.hhssssssssh..', '.hsssssssssh..',
  '..ssesssess...', '..ssssssssd...', '..sddsssdds...', '...ssssssss...', '....dssssd....',
  '..JJJJJJJJJJ..', '.JjjjjjjjjjjJ.', '.JjjjrrrrjjjJ.', '.JjjjrrrrjjjJ.', '.JjjjjjjjjjjJ.',
  'sJjjjjjjjjjjJs', '.kkkkkkkkkkkk.', '..tttt..tttt..', '..tttt..tttt..', '..bbbb..bbbb..'];

const S = {
  id: null, rooms: [], where: null, moves: 0, findings: [], patches: [],
  spots: {}, px: 0, target: 0, started: 0, over: false, walls: null,
};

/* ---------- the floor ---------- */
const stage = $('stage');
const TOP = 20;
const MON_TOP = 58, MON_H = 196;        // the upright monitor that shows the page
const GND_TOP = 298, GND_BOT = 606;     // the isometric ground band
const MANY = 488;                        // the man's foot line on the floor

// a solid in 2:1 isometric: a top diamond and its two lit side faces
function isoBox(cx, topY, hw, h, topF, leftF, rightF, stroke) {
  const hh = hw * 0.5;
  mk('polygon', { points: `${cx},${topY} ${cx + hw},${topY + hh} ${cx},${topY + hh * 2} ${cx - hw},${topY + hh}`, fill: topF, stroke: stroke || '#2b3540', 'stroke-width': 1 }, stage);
  mk('polygon', { points: `${cx - hw},${topY + hh} ${cx},${topY + hh * 2} ${cx},${topY + hh * 2 + h} ${cx - hw},${topY + hh + h}`, fill: leftF }, stage);
  mk('polygon', { points: `${cx},${topY + hh * 2} ${cx + hw},${topY + hh} ${cx + hw},${topY + hh + h} ${cx},${topY + hh * 2 + h}`, fill: rightF }, stage);
}

// each room shows its state in colour: cool slate idle, amber while probed, green clean, red breached
const STATE = {
  idle:   { line: '#2c3540', lamp: '#2b313a', pool: '#0e1726', bar: 0.45 },
  active: { line: '#f0a93b', lamp: '#f0a93b', pool: '#2c1f09', bar: 1 },
  clean:  { line: '#2f6b46', lamp: '#5ad67d', pool: '#0c2016', bar: 1 },
  breach: { line: '#b5403a', lamp: '#ff5a52', pool: '#2a0c0a', bar: 1 },
};

// the page itself, drawn on the monitor (the bezel is drawn by the caller, so it can be recoloured)
function screen(mx, my, mw, mh, r) {
  mk('rect', { x: mx, y: my, width: mw, height: mh, fill: '#0b1017' }, stage);
  mk('rect', { x: mx + 8, y: my + 8, width: mw - 16, height: 14, fill: '#121924' }, stage);
  for (let i = 0; i < Math.min(4, Math.floor((mw - 20) / 34)); i++) mk('rect', { x: mx + 14 + i * 34, y: my + 13, width: 22, height: 4, fill: '#28323f' }, stage);
  mk('rect', { x: mx + 8, y: my + 32, width: Math.min(140, mw - 40), height: 10, fill: '#33424f' }, stage);
  let yy = my + 52; const wd = [0.9, 0.78, 0.86, 0.6, 0.82];
  for (let i = 0; i < 5; i++) { mk('rect', { x: mx + 8, y: yy, width: (mw - 20) * wd[i], height: 4, fill: '#1a2230' }, stage); yy += 9; }
  if (r.forms || r.inputs) {
    const fy = my + 112, fh = mh - 122;
    mk('rect', { x: mx + 8, y: fy, width: mw - 16, height: fh, fill: '#0a0f17', stroke: '#2e3a49' }, stage);
    for (let i = 0; i < Math.min(3, r.inputs || 1); i++) mk('rect', { x: mx + 18, y: fy + 10 + i * 20, width: mw - 44, height: 12, fill: '#141c28', stroke: '#263241' }, stage);
    mk('rect', { x: mx + 18, y: fy + fh - 18, width: 48, height: 13, fill: '#2b3a4e' }, stage);
  } else if (/:id|:uuid|:hash/.test(r.name)) {
    const n = Math.min(5, Math.floor((mw - 16) / 42));
    for (let i = 0; i < n; i++) mk('rect', { x: mx + 10 + i * 42, y: my + 112, width: 34, height: mh - 124, fill: '#0f1620', stroke: '#2a3542' }, stage);
  } else {
    mk('rect', { x: mx + 8, y: my + 118, width: mw - 16, height: 44, fill: '#10151d', stroke: '#1c2530' }, stage);
    mk('polygon', { points: `${mx + 8},${my + 162} ${mx + 44},${my + 134} ${mx + 74},${my + 150} ${mx + 124},${my + 122} ${mx + mw - 8},${my + 162}`, fill: '#1a2330' }, stage);
  }
}

function drawRooms(rooms) {
  while (stage.firstChild) stage.removeChild(stage.firstChild);
  S.spots = {}; S.scan = null; S.manG = null; S.nodes = null;

  const defs = mk('defs', {}, stage);
  mk('rect', { x: 0, y: GND_TOP, width: 1180, height: GND_BOT - GND_TOP }, mk('clipPath', { id: 'gnd' }, defs));
  const glow = mk('filter', { id: 'glow', x: '-60%', y: '-60%', width: '220%', height: '220%' }, defs);
  mk('feGaussianBlur', { stdDeviation: '3', result: 'b' }, glow);
  const gm = mk('feMerge', {}, glow); mk('feMergeNode', { in: 'b' }, gm); mk('feMergeNode', { in: 'SourceGraphic' }, gm);
  const scanG = mk('linearGradient', { id: 'scan', x1: '0', x2: '1', y1: '0', y2: '0' }, defs);
  mk('stop', { offset: '0', 'stop-color': '#9fc0ff', 'stop-opacity': '0' }, scanG);
  mk('stop', { offset: '0.5', 'stop-color': '#9fc0ff', 'stop-opacity': '0.1' }, scanG);
  mk('stop', { offset: '1', 'stop-color': '#9fc0ff', 'stop-opacity': '0' }, scanG);
  const bwG = mk('linearGradient', { id: 'bw', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
  mk('stop', { offset: '0', 'stop-color': '#0d131c' }, bwG);
  mk('stop', { offset: '1', 'stop-color': '#070a10' }, bwG);
  const vigG = mk('radialGradient', { id: 'vig', cx: '50%', cy: '44%', r: '72%' }, defs);
  mk('stop', { offset: '0.52', 'stop-color': '#000', 'stop-opacity': '0' }, vigG);
  mk('stop', { offset: '1', 'stop-color': '#000', 'stop-opacity': '0.55' }, vigG);

  // back wall, a glowing horizon, and the isometric tiled floor
  mk('rect', { x: 0, y: 0, width: 1180, height: GND_TOP, fill: 'url(#bw)' }, stage);
  mk('rect', { x: 0, y: GND_TOP, width: 1180, height: GND_BOT - GND_TOP, fill: '#0a0e14' }, stage);
  mk('rect', { x: 0, y: GND_TOP - 2, width: 1180, height: 3, fill: '#1d2c3c', opacity: 0.8, filter: 'url(#glow)' }, stage);
  const grid = mk('g', { 'clip-path': 'url(#gnd)' }, stage);
  for (let c = GND_TOP - 620; c < GND_BOT; c += 34) mk('line', { x1: 0, y1: c, x2: 1180, y2: c + 590, stroke: '#141d28', 'stroke-width': 1 }, grid);
  for (let c = GND_TOP; c < GND_BOT + 620; c += 34) mk('line', { x1: 0, y1: c, x2: 1180, y2: c - 590, stroke: '#141d28', 'stroke-width': 1 }, grid);

  if (!rooms.length) { txt(stage, 40, 310, 'no rooms yet - send him in', '#3f4652', 13); return; }

  const w = Math.max(210, Math.floor(1140 / rooms.length));
  let x = 20;
  for (const r of rooms) {
    const cx = x + w / 2, mw = w - 40, mx = x + 20, my = MON_TOP, pedTop = GND_TOP - 4, hw = mw * 0.44;
    const pool = mk('ellipse', { cx, cy: pedTop + hw + 28, rx: hw * 1.3, ry: hw * 0.5, fill: STATE.idle.pool, opacity: 0.9, filter: 'url(#glow)', 'pointer-events': 'none' }, stage);
    mk('ellipse', { cx, cy: pedTop + hw + 42, rx: hw * 0.88, ry: hw * 0.3, fill: '#000', opacity: 0.42 }, stage);   // grounding shadow
    isoBox(cx, pedTop, hw, 34, '#121a24', '#0b1119', '#070b11', '#283340');   // pedestal
    mk('rect', { x: cx - 7, y: my + MON_H, width: 14, height: pedTop - (my + MON_H) + 6, fill: '#0f151d', stroke: '#222c38' }, stage);   // stand
    const bezel = mk('rect', { x: mx - 4, y: my - 4, width: mw + 8, height: MON_H + 8, rx: 3, fill: '#05070b', stroke: STATE.idle.line, 'stroke-width': 1.5 }, stage);
    screen(mx, my, mw, MON_H, r);
    const accent = mk('rect', { x: mx, y: my + MON_H + 4, width: mw, height: 3, fill: STATE.idle.line, opacity: STATE.idle.bar }, stage);
    const nameW = r.name.length * 7.6 + 16;
    mk('rect', { x: cx - nameW / 2, y: my - 32, width: nameW, height: 20, rx: 2, fill: '#0a0c10', stroke: '#2b313a' }, stage);
    txt(stage, cx - nameW / 2 + 8, my - 18, r.name, '#aeb4c0', 11);
    const lamp = mk('circle', { cx: cx + nameW / 2 + 9, cy: my - 22, r: 5, fill: STATE.idle.lamp }, stage);
    S.spots[r.name] = { cx, mx, my, mw, mh: MON_H, pedY: pedTop + hw * 0.5, lamp, bezel, accent, pool, bad: 0, mid: Math.round(cx) - 32 };
    x += w;
  }

  // ambient probe drones drifting over the floor, so the room is never still
  S.nodes = [];
  const ng = mk('g', {}, stage);
  for (let i = 0; i < 7; i++) {
    const nx = 80 + Math.random() * 1020, ny = GND_TOP + 24 + Math.random() * (GND_BOT - GND_TOP - 60);
    const el = mk('circle', { cx: nx, cy: ny, r: 2.2, fill: '#f0a93b', opacity: 0.45, filter: 'url(#glow)', 'pointer-events': 'none' }, ng);
    S.nodes.push({ el, x: nx, y: ny, vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.22, ph: Math.random() * 6 });
  }

  mk('rect', { x: 0, y: 0, width: 1180, height: 650, fill: 'url(#vig)', 'pointer-events': 'none' }, stage);   // vignette
  S.scan = mk('rect', { x: -300, y: GND_TOP - 8, width: 240, height: GND_BOT - GND_TOP + 16, fill: 'url(#scan)', transform: 'skewX(-24)', 'pointer-events': 'none' }, stage);
  S.shade = mk('ellipse', { cx: 92, cy: MANY + 2, rx: 32, ry: 9, fill: '#000', opacity: 0.5 }, stage);
  S.manG = mk('g', {}, stage);
  S.plate = mk('rect', { x: 0, y: MANY - 150, width: 0, height: 24, rx: 2, fill: '#0a0c10', stroke: '#3a4350', opacity: 0 }, stage);
  S.plateT = txt(stage, 0, MANY - 134, '', '#f0a93b', 11);
  S.nameT = txt(stage, 0, MANY + 22, 'THE MAN', '#d6d9df', 10);
  S.fx = mk('g', {}, stage);   // one-shot effects layer: probes, breach flashes, tags

  const first = rooms[0] && S.spots[rooms[0].name];
  S.px = S.target = first ? first.mid : 60;
}

// recolour a room by state: bezel, status bar, lamp and the light pool under it all shift together
function setRoomState(name, st) {
  const sp = S.spots[name]; if (!sp) return;
  const c = STATE[st]; if (!c) return;
  sp.bezel.setAttribute('stroke', c.line);
  sp.bezel.setAttribute('filter', st === 'idle' ? '' : 'url(#glow)');
  sp.accent.setAttribute('fill', c.line);
  sp.accent.setAttribute('opacity', c.bar);
  sp.lamp.setAttribute('fill', c.lamp);
  sp.lamp.setAttribute('filter', st === 'idle' ? '' : 'url(#glow)');
  sp.pool.setAttribute('fill', c.pool);
  sp.state = st;
}

function drawMan(x, y, step) {
  if (!S.manG) return;
  while (S.manG.firstChild) S.manG.removeChild(S.manG.firstChild);
  MAN.forEach((row, ry) => [...row].forEach((c, rx) => {
    if (c === '.') return;
    const cx = step && ry >= 19 ? rx + (step === 1 ? 1 : -1) : rx;
    mk('rect', { x: x + cx * 5, y: y + ry * 5, width: 5, height: 5, fill: PAL[c] }, S.manG);
  }));
}

// A small quantum circuit that runs on its own, always, so the panel feels alive even at idle:
// three qubit wires with gates, a sweep pulse running the circuit left to right, and a row of
// amplitude bars breathing underneath. Decoration, not live data.
function initCircuit() {
  const svg = $('c-map');
  if (!svg) return;
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const wires = [9, 18, 27];
  for (const y of wires) mk('line', { x1: 6, y1: y, x2: 150, y2: y, stroke: '#1d2630', 'stroke-width': 1 }, svg);
  const gatePlan = [[24, 0, 'H'], [24, 1, 'H'], [24, 2, 'H'], [48, 0, 'Z'], [72, 1, 'X'], [72, 2, 'Z'], [96, 0, 'Z'], [120, 1, 'X'], [120, 0, 'H']];
  const gates = gatePlan.map(([gx, wi, lab]) => {
    const y = wires[wi];
    const r = mk('rect', { x: gx - 5, y: y - 5, width: 10, height: 10, rx: 1, fill: '#0e141c', stroke: '#39434f' }, svg);
    const tx = mk('text', { x: gx, y: y + 2.6, 'text-anchor': 'middle', 'font-size': 6.5, fill: '#5f6b7a', 'font-family': 'ui-monospace,monospace' }, svg);
    tx.textContent = lab;
    return { gx, r, tx };
  });
  const bars = [];
  for (let i = 0; i < 18; i++) bars.push(mk('rect', { x: 8 + i * 7.9, y: 48, width: 6, height: 2, fill: '#233041' }, svg));
  const sweep = mk('line', { x1: 6, y1: 3, x2: 6, y2: 51, stroke: '#f0a93b', 'stroke-width': 1, opacity: 0.55 }, svg);
  S.circ = { gates, bars, sweep };
}

function animCircuit(t) {
  const c = S.circ;
  if (!c) return;
  const sx = 8 + ((t / 2400) % 1) * 132;              // the sweep running the circuit
  c.sweep.setAttribute('x1', sx); c.sweep.setAttribute('x2', sx);
  for (const g of c.gates) {                          // a gate lights as the sweep crosses it
    const on = Math.abs(g.gx - sx) < 7;
    g.r.setAttribute('stroke', on ? '#f0a93b' : '#39434f');
    g.r.setAttribute('fill', on ? '#241d10' : '#0e141c');
    g.tx.setAttribute('fill', on ? '#f0c074' : '#5f6b7a');
  }
  for (let i = 0; i < c.bars.length; i++) {           // amplitudes breathing underneath
    const h = 2 + (Math.sin(t / 360 + i * 0.7) * 0.5 + 0.5) * 9;
    c.bars[i].setAttribute('height', h);
    c.bars[i].setAttribute('y', 50 - h);
  }
}

function tick(t) {
  animCircuit(t);
  if (S.scan) S.scan.setAttribute('x', ((t / 7000) % 1) * 1560 - 300);   // slow light sweep across the floor
  if (S.nodes) for (const n of S.nodes) {
    n.x += n.vx; n.y += n.vy;
    if (n.x < 40 || n.x > 1140) n.vx *= -1;
    if (n.y < GND_TOP + 12 || n.y > GND_BOT - 12) n.vy *= -1;
    n.el.setAttribute('cx', n.x);
    n.el.setAttribute('cy', n.y + Math.sin(t / 600 + n.ph) * 3);
    n.el.setAttribute('opacity', 0.28 + (Math.sin(t / 500 + n.ph) * 0.5 + 0.5) * 0.4);
  }
  updateScope(t);
  if (S.manG) {
    const moving = Math.abs(S.target - S.px) > 2;
    if (moving) S.px += Math.sign(S.target - S.px) * 2.6; else S.px = S.target;
    const step = moving ? (Math.floor(t / 110) % 2 ? 1 : 2) : 0;
    drawMan(S.px, MANY - 100 - (step ? (Math.floor(t / 110) % 2) : 0), step);
    S.shade.setAttribute('cx', S.px + 32);
    S.nameT.setAttribute('x', S.px + 6);
    const label = S.think || '';
    const w = label.length * 6.6 + 18;
    S.plate.setAttribute('x', S.px - w / 2 + 32); S.plate.setAttribute('width', w);
    S.plate.setAttribute('opacity', moving || !label ? 0 : 1);
    S.plateT.setAttribute('x', S.px - w / 2 + 41);
    S.plateT.setAttribute('opacity', moving || !label ? 0 : 1);
    S.plateT.textContent = label.length > 46 ? label.slice(0, 45) + '…' : label;
  }
  if (S.started && !S.over) {
    const s = Math.floor((Date.now() - S.started) / 1000);
    $('k-clock').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

/* ---------- panels ---------- */
function paintRooms() {
  $('rooms').innerHTML = S.rooms.map((r) => {
    const sp = S.spots[r.name];
    const colour = sp?.bad ? '#ff5a52' : r.name === S.where ? '#f0a93b' : r.done ? '#5ad67d' : '#2a2f38';
    return `<div class="room"><span class="chip" style="background:${colour}"></span><span>${esc(r.name)}</span><span class="st">${r.score != null ? r.score.toFixed(2) : ''}</span></div>`;
  }).join('') || '<p class="small">none yet</p>';
  $('rooms-n').textContent = S.rooms.length;
  $('k-rooms').textContent = S.rooms.length;
}

function paintFindings() {
  $('findings').innerHTML = S.findings.map((f) =>
    `<div class="find"><b>${esc(f.class)}</b> <span style="color:#5b616c">${esc(f.room)}</span><p>${esc(f.why)}</p></div>`).join('')
    || '<p class="small">none yet</p>';
  $('find-n').textContent = S.findings.length;
  $('k-open').textContent = S.findings.length;
}

function paintPatches() {
  $('patches').innerHTML = S.patches.map((p, i) => {
    const body = esc(p.diff).split('\n').map((l) =>
      `<span class="${l.startsWith('-') ? 'minus' : l.startsWith('+') ? 'plus' : 'ctx'}">${l.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</span>`).join('\n');
    return `<div class="patch"><h6><span>${esc(p.file)}</span>${p.signed ? '<span class="seal">SIGNED &#10003;</span>' : '<span style="color:#f0a93b">WAITING</span>'}</h6>
      <pre>${body}</pre>
      <div class="act">${p.signed
        ? `<button class="undo" data-undo="${i}">PUT IT BACK</button>`
        : `<button data-sign="${i}">SIGN IT</button>`}</div></div>`;
  }).join('') || '<p class="small">nothing waiting</p>';
  $('k-patch').textContent = S.patches.filter((p) => !p.signed).length;
  $('k-signed').textContent = S.patches.filter((p) => p.signed).length;
}

$('patches').addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const sign = b.dataset.sign, undo = b.dataset.undo;
  b.disabled = true;
  const r = await fetch(sign ? '/api/sign' : '/api/revert', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: S.id, i: Number(sign ?? undo) }),
  }).then((x) => x.json());
  if (r.error) { alert(r.error); b.disabled = false; return; }
  S.patches[Number(sign ?? undo)].signed = Boolean(sign);
  paintPatches();
  if (sign) { const el = $('patches').children[Number(sign)]; if (el) el.classList.add('lit'); }   // seal stamp
});

function clock() {
  if (!S.started) return '00:00';
  const s = Math.floor((Date.now() - S.started) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function feed(line) {
  const d = document.createElement('div');
  d.innerHTML = `<time>${clock()}</time> ${line}`;
  $('feed').prepend(d);
  while ($('feed').children.length > 7) $('feed').lastChild.remove();
}

/* ---------- floor drama ---------- */
// SMIL inserted at runtime must be kicked with beginElement, or begin="0s" fires in the past.
function smil(el, name, opts) { const a = mk(name, { ...opts, begin: 'indefinite' }, el); a.beginElement(); return a; }
const PAYLOADS = ["'><svg onload=1>", '?id=2', '../../etc', '{{7*7}}', "admin'--", '<img src=x>'];

function pulseRing(cx, cy, colour) {
  const g = S.fx; if (!g) return;
  const c = mk('circle', { cx, cy, r: 6, fill: 'none', stroke: colour, 'stroke-width': 2.5, opacity: 0.9 }, g);
  smil(c, 'animate', { attributeName: 'r', from: 6, to: 68, dur: '0.85s', fill: 'freeze' });
  smil(c, 'animate', { attributeName: 'opacity', from: 0.9, to: 0, dur: '0.85s', fill: 'freeze' });
  setTimeout(() => c.remove(), 900);
}

// he throws a payload at the monitor; it reacts
function probe(room) {
  const sp = S.spots[room]; if (!sp || !S.fx) return;
  const tx = sp.cx, ty = sp.my + sp.mh / 2, sx = S.px + 32, sy = MANY - 70;
  const t = mk('text', { x: sx, y: sy, fill: '#f0a93b', 'font-family': 'ui-monospace,monospace', 'font-size': 12, opacity: 0 }, S.fx);
  t.textContent = PAYLOADS[Math.floor(Math.random() * PAYLOADS.length)];
  smil(t, 'animateTransform', { attributeName: 'transform', type: 'translate', from: '0 0', to: `${tx - sx} ${ty - sy}`, dur: '0.7s', fill: 'freeze' });
  smil(t, 'animate', { attributeName: 'opacity', values: '0;0.95;0.95;0', dur: '0.75s', fill: 'freeze' });
  setTimeout(() => { t.remove(); pulseRing(tx, ty, '#5bd0ff'); spike(0.8); }, 700);
}

// a bug lands: the monitor flashes red, stays tinted, and a tag stamps on
function breach(room, cls) {
  const sp = S.spots[room]; if (!sp || !S.fx) return;
  const r = mk('rect', { x: sp.mx - 4, y: sp.my - 4, width: sp.mw + 8, height: sp.mh + 8, fill: '#ff3b30', opacity: 0, 'pointer-events': 'none' }, S.fx);
  smil(r, 'animate', { attributeName: 'opacity', values: '0;0.55;0.06;0.22;0.12', keyTimes: '0;0.12;0.4;0.7;1', dur: '1.1s', fill: 'freeze' });
  const label = ('BREACH / ' + cls).toUpperCase();
  const tw = label.length * 7.3 + 20, tx0 = sp.cx - tw / 2, ty = sp.my + sp.mh / 2 - 12;
  const tg = mk('g', { transform: `translate(${tx0} ${ty})`, opacity: 0 }, S.fx);
  mk('rect', { x: 0, y: 0, width: tw, height: 24, fill: '#2a0b0a', stroke: '#ff5a52', 'stroke-width': 1.5 }, tg);
  txt(tg, 10, 16, label, '#ff8a82', 11);
  smil(tg, 'animate', { attributeName: 'opacity', values: '0;1', dur: '0.3s', fill: 'freeze' });
  smil(tg, 'animateTransform', { attributeName: 'transform', type: 'translate', values: `${tx0} ${ty - 16};${tx0} ${ty}`, dur: '0.35s', fill: 'freeze' });
  pulseRing(sp.cx, sp.my + sp.mh / 2, '#ff5a52');
  spike(1);
}

/* ---------- caption + probe scope ---------- */
let capTimer = 0;
function caption(text) {
  const el = $('cap'); if (!el) return;
  el.textContent = text; el.classList.add('on');
  clearTimeout(capTimer); capTimer = setTimeout(() => el.classList.remove('on'), 2800);
}
function spike(a) { S.spikeAmp = Math.max(S.spikeAmp || 0, a); }
function updateScope(t) {
  const pl = $('wave'); if (!pl) return;
  if (!S.wave) S.wave = new Array(90).fill(0);
  S.wave.shift();
  let v = Math.sin(t / 120) * 0.05 + (Math.random() - 0.5) * 0.07;
  if (Math.random() < 0.008) spike(0.3);
  if ((S.spikeAmp || 0) > 0.02) { v += S.spikeAmp; S.spikeAmp *= 0.8; }
  S.wave.push(v);
  pl.setAttribute('points', S.wave.map((s, i) => `${(i / 89) * 150},${18 - s * 32}`).join(' '));
}

/* ---------- events ---------- */
function handle(e) {
  switch (e.type) {
    case 'phase':
      $('phase').textContent = e.phase;
      $('status').textContent = e.phase;
      $('bar').style.width = { scouting: '15%', choosing: '35%', walking: '70%', waiting: '100%' }[e.phase] ?? '0';
      break;
    case 'files': feed(`<span>read</span> ${e.count} code files`); break;
    case 'scouted':
      feed(`<span>walked</span> ${e.fetched} pages, found ${e.routes.length} routes`);
      S.all = e.routes;
      caption(`${e.routes.length} doors. he can only open a few.`);
      break;
    case 'chosen': {
      $('engine').textContent = e.engine;
      $('c-qubits').textContent = e.qubits ?? '-';
      $('c-gates').textContent = e.gates ?? '-';
      $('c-runs').textContent = e.circuits ?? '-';
      $('c-states').textContent = e.states ?? '-';
      initCircuit();   // keep the live circuit animation running; real counts show in the lines above
      S.rooms = e.rooms.map((n) => (S.all || []).find((r) => r.name === n) ?? { name: n });
      drawRooms(S.rooms);
      paintRooms();
      feed(`<span>circuit</span> chose ${e.rooms.length} of ${(S.all || []).length}`);
      caption(`${(S.all || []).length} doors. it opened ${e.rooms.length}.`);
      break;
    }
    case 'enter': {
      S.where = e.room;
      $('where').textContent = e.room;
      const sp = S.spots[e.room];
      if (sp) S.target = sp.mid;
      setRoomState(e.room, 'active');
      paintRooms();
      setTimeout(() => probe(e.room), 900);   // after he has walked over, he pokes it
      break;
    }
    case 'move':
      S.moves++; $('k-moves').textContent = S.moves;
      S.think = e.think;
      $('think').textContent = e.think;
      break;
    case 'read': feed(`<span>read</span> ${esc(e.file)}`); break;
    case 'finding': {
      S.findings.push(e);
      const sp = S.spots[e.room]; if (sp) sp.bad++;
      setRoomState(e.room, 'breach');
      breach(e.room, e.class);
      caption(`FOUND / ${esc(e.class)} in ${esc(e.room)}`);
      feed(`<span style="color:#ff5a52">found</span> ${esc(e.class)} in ${esc(e.room)}`);
      paintFindings(); paintRooms();
      break;
    }
    case 'patch':
      S.patches.push({ file: e.file, why: e.why, diff: e.diff, signed: false });
      feed(`<span style="color:#f0a93b">patch</span> ${esc(e.file)} waiting`);
      paintPatches();
      break;
    case 'refused': feed(`<span>patch refused</span> ${esc(e.why)}`); break;
    case 'note': feed(`<span>nothing</span> ${esc(e.why)}`); break;
    case 'leave': {
      const r = S.rooms.find((x) => x.name === e.room); if (r) r.done = true;
      const sp = S.spots[e.room]; if (sp) setRoomState(e.room, sp.bad ? 'breach' : 'clean');
      paintRooms();
      break;
    }
    case 'broke': feed(`<span style="color:#ff5a52">broke</span> ${esc(e.why)}`); break;
    case 'over':
      S.over = true;
      caption(S.findings.length ? `${S.findings.length} ${S.findings.length > 1 ? 'holes' : 'hole'}. nothing changes until you sign.` : 'clean. nothing to sign.');
      $('status').textContent = 'done - your move';
      $('go').querySelector('button').disabled = false;
      $('stop').hidden = true;
      break;
  }
}

/* ---------- start ---------- */
$('go').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = ev.target.querySelector('button');
  btn.disabled = true;
  const r = await fetch('/api/run', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site: $('site').value, root: $('root').value, budget: Number($('budget').value) }),
  }).then((x) => x.json());
  if (r.error) { alert(r.error); btn.disabled = false; return; }
  $('intro')?.classList.add('hide');
  S.id = r.id; S.started = Date.now(); S.over = false;
  S.rooms = []; S.findings = []; S.patches = []; S.moves = 0;
  paintFindings(); paintPatches(); paintRooms();
  $('contract').textContent = ` · ${$('site').value}`;
  $('stop').hidden = false;
  const src = new EventSource(`/live/${r.id}`);
  src.onmessage = (m) => handle(JSON.parse(m.data));
  src.onerror = () => { if (S.over) src.close(); };
});

$('stop').addEventListener('click', () => fetch('/api/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }));
$('intro')?.addEventListener('click', () => $('intro').classList.add('hide'));

initCircuit();
drawRooms([]);

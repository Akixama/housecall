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
const TOP = 20, FH = 600, BASE = TOP + FH, FY = BASE - 66;

function drawRooms(rooms) {
  while (stage.firstChild) stage.removeChild(stage.firstChild);
  S.spots = {};
  S.scan = null;
  if (!rooms.length) { txt(stage, 40, 300, 'no rooms yet - send him in', '#3f4652', 13); return; }

  const total = 1140, w = Math.max(190, Math.floor(total / rooms.length));
  let x = 20;
  const INS = 26;   // how much the floor narrows toward the back - shallow, so it reads 3D but stays a card
  for (const r of rooms) {
    // A shallow diorama: a lit back wall standing up to the horizon (FY), a floor receding
    // from the front edge (BASE) up to it, and a dark wall down each side.
    mk('rect', { x, y: TOP, width: w, height: FY - TOP, fill: '#0d121b', stroke: '#2b313a' }, stage);                 // back wall
    mk('rect', { x, y: FY, width: w, height: BASE - FY, fill: '#070a0e' }, stage);                                    // behind floor (dark)
    mk('polygon', { points: `${x},${BASE} ${x + w},${BASE} ${x + w - INS},${FY} ${x + INS},${FY}`, fill: '#161d28' }, stage); // floor
    mk('polygon', { points: `${x},${FY} ${x + INS},${FY} ${x},${BASE}`, fill: '#0a0d13' }, stage);                    // left baseboard
    mk('polygon', { points: `${x + w},${FY} ${x + w - INS},${FY} ${x + w},${BASE}`, fill: '#070a0f' }, stage);        // right baseboard
    mk('line', { x1: x, y1: FY, x2: x + w, y2: FY, stroke: '#2a333f', 'stroke-width': 1 }, stage);                    // where wall meets floor
    for (let i = 1; i <= 4; i++) {   // perspective seams on the floor, closer together toward the back
      const f = i / 5, fy2 = FY + (BASE - FY) * f;
      mk('line', { x1: x + INS * (1 - f), y1: fy2, x2: x + w - INS * (1 - f), y2: fy2, stroke: '#222a36', 'stroke-width': 0.6, opacity: 0.6 }, stage);
    }

    // what the page holds, drawn as the room's furniture. A shallow extrude up-right (d px)
    // gives each piece a top and side face so it reads as solid - three deep, not a scene.
    const D = 6;
    const box3 = (bx, by, bw, bh, face, top, side, stroke) => {
      mk('polygon', { points: `${bx + bw},${by} ${bx + bw + D},${by - D} ${bx + bw + D},${by + bh - D} ${bx + bw},${by + bh}`, fill: side }, stage);
      mk('polygon', { points: `${bx},${by} ${bx + D},${by - D} ${bx + bw + D},${by - D} ${bx + bw},${by}`, fill: top }, stage);
      mk('rect', { x: bx, y: by, width: bw, height: bh, fill: face, stroke: stroke || 'none', 'stroke-width': 0.8 }, stage);
    };

    const wy = TOP + 44;
    box3(x + 14, wy, w - 28, 16, '#0e1116', '#1b2028', '#070a0d', '#1e232b');   // nav bar
    for (let i = 0; i < Math.min(4, Math.floor((w - 40) / 44)); i++) mk('rect', { x: x + 22 + i * 44, y: wy + 6, width: 30, height: 4, fill: '#232a34' }, stage);
    box3(x + 14, wy + 28, Math.min(150, w - 40), 11, '#2b3340', '#3a434f', '#1c222a');   // headline
    for (let i = 0; i < 3; i++) mk('rect', { x: x + 14, y: wy + 52 + i * 10, width: (w - 60) * [0.9, 0.7, 0.5][i], height: 4, fill: '#191e26' }, stage);

    // the rest of the page, faint on the back wall, so the room looks like the actual site -
    // a block of copy, a picture, more copy - standing behind the furniture he interacts with.
    let by = wy + 96;
    const para = (n, wd) => { for (let i = 0; i < n; i++) { mk('rect', { x: x + 16, y: by, width: (w - 44) * wd[i % wd.length], height: 3, fill: '#141a22' }, stage); by += 9; } by += 10; };
    para(4, [0.92, 0.84, 0.9, 0.6]);
    mk('rect', { x: x + 16, y: by, width: w - 40, height: 70, fill: '#10151d', stroke: '#1a212b' }, stage);   // a picture
    mk('polygon', { points: `${x + 16},${by + 70} ${x + 46},${by + 40} ${x + 70},${by + 56} ${x + 110},${by + 24} ${x + w - 24},${by + 70}`, fill: '#171f2a' }, stage);
    mk('circle', { cx: x + w - 44, cy: by + 20, r: 7, fill: '#1c242f' }, stage);
    by += 84;
    para(3, [0.88, 0.7, 0.8]);

    if (r.forms || r.inputs) {           // a form to poke
      box3(x + 20, FY - 118, Math.min(140, w - 50), 100, '#0c1017', '#141b25', '#070b11', '#333b48');
      for (let i = 0; i < Math.min(3, r.inputs || 1); i++) box3(x + 30, FY - 104 + i * 26, Math.min(116, w - 72), 14, '#161b23', '#202733', '#0d1017', '#262d38');
      box3(x + 30, FY - 26, 36, 12, '#2a3340', '#39465a', '#1b222b');   // submit button
    } else if (/:id|:uuid|:hash/.test(r.name)) {   // other people's things, in a row
      for (let i = 0; i < Math.min(5, Math.floor((w - 40) / 50)); i++) {
        box3(x + 26 + i * 50, FY - 88, 38, 88, '#12161e', '#1b2029', '#0a0d12', '#2a313c');
        mk('rect', { x: x + 32 + i * 50, y: FY - 76, width: 26, height: 4, fill: '#2b3341' }, stage);
      }
    } else {                              // a plain page: a desk
      box3(x + 30, FY - 40, 80, 6, '#333b48', '#444e5e', '#20262f');
      mk('rect', { x: x + 34, y: FY - 34, width: 6, height: 34, fill: '#262d38' }, stage);
      mk('rect', { x: x + 102, y: FY - 34, width: 6, height: 34, fill: '#262d38' }, stage);
    }

    mk('rect', { x: x + 10, y: TOP + 9, width: r.name.length * 7.6 + 44, height: 19, fill: '#0a0c10', stroke: '#2b313a' }, stage);
    txt(stage, x + 17, TOP + 22, r.name, '#aeb4c0', 11);
    const lamp = mk('rect', { x: x + r.name.length * 7.6 + 30, y: TOP + 13, width: 9, height: 9, fill: '#2b313a' }, stage);

    S.spots[r.name] = { x, w, mid: x + Math.floor(w / 2) - 35, lamp, bad: 0 };
    x += w;
  }
  S.walls = mk('g', {}, stage);
  S.shade = mk('rect', { x: 0, y: FY - 2, width: 76, height: 4, fill: '#000', opacity: .5 }, stage);
  S.manG = mk('g', {}, stage);
  S.plate = mk('rect', { x: 0, y: FY - 150, width: 0, height: 24, fill: '#0a0c10', stroke: '#3a4350', opacity: 0 }, stage);
  S.plateT = txt(stage, 0, FY - 134, '', '#f0a93b', 11);
  S.nameT = txt(stage, 0, FY + 16, 'THE MAN', '#d6d9df', 10);
  S.fx = mk('g', {}, stage);   // one-shot effects layer: probes, breach flashes, tags
  // a slow light sweep over the rooms, like a scanner passing across the floor
  const defs = mk('defs', {}, stage);
  const grad = mk('linearGradient', { id: 'scan', x1: '0', x2: '1', y1: '0', y2: '0' }, defs);
  mk('stop', { offset: '0', 'stop-color': '#9fc0ff', 'stop-opacity': '0' }, grad);
  mk('stop', { offset: '0.5', 'stop-color': '#9fc0ff', 'stop-opacity': '0.10' }, grad);
  mk('stop', { offset: '1', 'stop-color': '#9fc0ff', 'stop-opacity': '0' }, grad);
  S.scan = mk('rect', { x: -220, y: TOP, width: 220, height: FH, fill: 'url(#scan)', 'pointer-events': 'none' }, stage);

  const first = rooms[0] && S.spots[rooms[0].name];
  S.px = S.target = first ? first.mid : 60;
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
  if (S.scan) S.scan.setAttribute('x', ((t / 7000) % 1) * (1180 + 220) - 220);   // slow sweep across the rooms
  if (S.manG) {
    const moving = Math.abs(S.target - S.px) > 2;
    if (moving) S.px += Math.sign(S.target - S.px) * 2.6; else S.px = S.target;
    const step = moving ? (Math.floor(t / 110) % 2 ? 1 : 2) : 0;
    drawMan(S.px, FY - 100 - (step ? (Math.floor(t / 110) % 2) : 0), step);
    S.shade.setAttribute('x', S.px - 2);
    S.nameT.setAttribute('x', S.px + 2);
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

function feed(line) {
  const d = document.createElement('div');
  d.innerHTML = line;
  $('feed').prepend(d);
  while ($('feed').children.length > 6) $('feed').lastChild.remove();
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

// he throws a payload at the room wall; it reacts
function probe(room) {
  const sp = S.spots[room]; if (!sp || !S.fx) return;
  const cx = sp.x + sp.w / 2, cy = FY - 60, sx = S.px + 32, sy = FY - 74;
  const t = mk('text', { x: sx, y: sy, fill: '#f0a93b', 'font-family': 'ui-monospace,monospace', 'font-size': 12, opacity: 0 }, S.fx);
  t.textContent = PAYLOADS[Math.floor(Math.random() * PAYLOADS.length)];
  smil(t, 'animateTransform', { attributeName: 'transform', type: 'translate', from: '0 0', to: `${cx - sx} ${cy - sy}`, dur: '0.7s', fill: 'freeze' });
  smil(t, 'animate', { attributeName: 'opacity', values: '0;0.95;0.95;0', dur: '0.75s', fill: 'freeze' });
  setTimeout(() => { t.remove(); pulseRing(cx, cy, '#5bd0ff'); }, 700);
}

// a bug lands: the room flashes red, stays tinted, and a tag stamps on
function breach(room, cls) {
  const sp = S.spots[room]; if (!sp || !S.fx) return;
  const r = mk('rect', { x: sp.x, y: TOP, width: sp.w, height: BASE - TOP, fill: '#ff3b30', opacity: 0, 'pointer-events': 'none' }, S.fx);
  smil(r, 'animate', { attributeName: 'opacity', values: '0;0.55;0.06;0.22;0.1', keyTimes: '0;0.12;0.4;0.7;1', dur: '1.1s', fill: 'freeze' });
  const label = ('BREACH / ' + cls).toUpperCase();
  const tw = label.length * 7.3 + 20, tx0 = sp.x + sp.w / 2 - tw / 2;
  const tg = mk('g', { transform: `translate(${tx0} ${FY - 152})`, opacity: 0 }, S.fx);
  mk('rect', { x: 0, y: 0, width: tw, height: 24, fill: '#2a0b0a', stroke: '#ff5a52', 'stroke-width': 1.5 }, tg);
  txt(tg, 10, 16, label, '#ff8a82', 11);
  smil(tg, 'animate', { attributeName: 'opacity', values: '0;1', dur: '0.3s', fill: 'freeze' });
  smil(tg, 'animateTransform', { attributeName: 'transform', type: 'translate', values: `${tx0} ${FY - 170};${tx0} ${FY - 152}`, dur: '0.35s', fill: 'freeze' });
  pulseRing(sp.x + sp.w / 2, FY - 60, '#ff5a52');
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
      break;
    }
    case 'enter': {
      S.where = e.room;
      $('where').textContent = e.room;
      const sp = S.spots[e.room];
      if (sp) S.target = sp.mid;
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
      const sp = S.spots[e.room]; if (sp) { sp.bad++; sp.lamp.setAttribute('fill', '#ff5a52'); }
      breach(e.room, e.class);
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
      const sp = S.spots[e.room]; if (sp && !sp.bad) sp.lamp.setAttribute('fill', '#5ad67d');
      paintRooms();
      break;
    }
    case 'broke': feed(`<span style="color:#ff5a52">broke</span> ${esc(e.why)}`); break;
    case 'over':
      S.over = true;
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

initCircuit();
drawRooms([]);

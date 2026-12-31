// Where he goes next.
//
// He has a budget of moves and more routes than he can walk. Each route has a score
// (how likely it is to be hiding something) and routes overlap: two that run the same
// code teach him almost nothing extra. Picking the best k of n with overlap is a real
// combinatorial problem — you cannot sort your way out of it, because the value of a
// route depends on which other routes you took.
//
// We write it as a QUBO, turn that into an Ising Hamiltonian, and run QAOA on a real
// quantum circuit simulated on this machine. No account, no hardware, no cost. The
// circuit is genuine: Hadamards, RZ, RZZ, RX. For sizes a laptop cannot simulate, the
// classical annealer below takes over, and we say which one answered.
import QuantumCircuit from 'quantum-circuit';
import { qaoa as qaoaFast, energies } from './statevector.mjs';

// A route he could walk: how promising it looks, and what it shares with the others.
// overlap is a map of other route names to how much they duplicate this one, 0 to 1.
export function qubo(routes, k, { penalty = null } = {}) {
  const n = routes.length;
  const a = routes.map((r) => -r.score);                 // we minimise, so value is negative cost
  const b = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const o = routes[i].overlap?.[routes[j].name] ?? routes[j].overlap?.[routes[i].name] ?? 0;
      b[i][j] = o * Math.min(routes[i].score, routes[j].score);
    }
  }
  // The penalty has to outweigh any gain from breaking the budget, or the answer cheats.
  const A = penalty ?? Math.max(...routes.map((r) => r.score)) * n + 1;
  return { n, k, a, b, A, routes };
}

// What one choice costs. x is an array of 0/1. Lower is better.
export function cost({ n, k, a, b, A }, x) {
  let c = 0, picked = 0;
  for (let i = 0; i < n; i++) {
    if (!x[i]) continue;
    picked++;
    c += a[i];
    for (let j = i + 1; j < n; j++) if (x[j]) c += b[i][j];
  }
  return c + A * (picked - k) ** 2;
}

// QUBO -> Ising, with x_i = (1 - z_i)/2.
function ising({ n, k, a, b, A }) {
  const h = new Array(n).fill(0);
  const J = Array.from({ length: n }, () => new Array(n).fill(0));
  // the budget penalty expands into both linear and quadratic parts
  const lin = a.map((v) => v - 2 * A * k + A);
  const quad = b.map((row) => row.slice());
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) quad[i][j] += 2 * A;

  for (let i = 0; i < n; i++) {
    h[i] = -lin[i] / 2;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const bij = i < j ? quad[i][j] : quad[j][i];
      h[i] -= bij / 4;
    }
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) J[i][j] = quad[i][j] / 4;
  return { h, J };
}

const bits = (idx, n) => Array.from({ length: n }, (_, i) => (idx >> i) & 1);

// One QAOA circuit: p rounds of (cost phase, mixer) on n qubits.
function circuit(n, { h, J }, gammas, betas) {
  const c = new QuantumCircuit(n);
  for (let q = 0; q < n; q++) c.addGate('h', -1, q);
  for (let r = 0; r < gammas.length; r++) {
    const g = gammas[r];
    for (let i = 0; i < n; i++) if (h[i]) c.addGate('rz', -1, i, { params: { phi: 2 * g * h[i] } });
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (!J[i][j]) continue;
        c.addGate('cx', -1, [i, j]);
        c.addGate('rz', -1, j, { params: { phi: 2 * g * J[i][j] } });
        c.addGate('cx', -1, [i, j]);
      }
    }
    for (let q = 0; q < n; q++) c.addGate('rx', -1, q, { params: { theta: 2 * betas[r] } });
  }
  c.run();
  return c;
}

// The full distribution over choices, straight out of the statevector.
function distribution(c) {
  const out = new Map();
  for (const [idx, amp] of Object.entries(c.state)) {
    const p = amp.re * amp.re + amp.im * amp.im;
    if (p > 1e-12) out.set(Number(idx), p);
  }
  return out;
}

// Runs the circuit. Returns the best choice it found, with the real numbers behind it.
export function quantumPick(problem, { rounds = 2, grid = 7, maxQubits = 16 } = {}) {
  const { n } = problem;
  if (n > maxQubits) return { engine: 'annealer', reason: `${n} routes is past what this machine can simulate`, ...anneal(problem) };

  const H = ising(problem);
  const span = Math.max(1, ...H.h.map(Math.abs), ...H.J.flat().map(Math.abs));
  // Every possible choice costed once, so the search below is only circuits, not arithmetic.
  const table = new Float64Array(1 << n);
  for (let idx = 0; idx < table.length; idx++) table[idx] = cost(problem, bits(idx, n));

  const E = energies(n, H.h, H.J);
  const angles = (g, be) => ({
    gammas: Array.from({ length: rounds }, (_, r) => (g * (r + 1)) / rounds),
    betas: Array.from({ length: rounds }, (_, r) => be * (1 - r / (rounds + 1))),
  });

  let best = null, circuits = 0;
  const shots = (g, be) => {
    const { gammas, betas } = angles(g, be);
    const p = qaoaFast(n, H.h, H.J, gammas, betas, E);
    circuits++;
    let expect = 0;
    for (let idx = 0; idx < p.length; idx++) expect += p[idx] * table[idx];
    if (!best || expect < best.expect) best = { expect, p, g, be };
  };

  // Coarse sweep, then a tighter one around whatever it liked. Far fewer circuits than
  // a flat grid, same answer in practice.
  const gMax = Math.PI / span, bMax = Math.PI / 2;
  for (let gi = 1; gi <= grid; gi++) for (let bi = 1; bi <= grid; bi++) shots((gMax * gi) / grid, (bMax * bi) / grid);
  const gStep = gMax / grid, bStep = bMax / grid, { g: g0, be: b0 } = best;
  for (let gi = -1; gi <= 1; gi++) {
    for (let bi = -1; bi <= 1; bi++) {
      if (!gi && !bi) continue;
      const g = g0 + (gi * gStep) / 2, be = b0 + (bi * bStep) / 2;
      if (g > 0 && be > 0) shots(g, be);
    }
  }

  // The winning parameters go back through the quantum-circuit library, and that run is
  // what we read the answer off. The fast pass only chose where to point it.
  const { gammas, betas } = angles(best.g, best.be);
  const dist = distribution(circuit(n, H, gammas, betas));

  let pick = null;
  for (const [idx, p] of dist) {
    const x = bits(idx, n);
    const c = table[idx];
    if (!pick || c < pick.cost || (c === pick.cost && p > pick.p)) pick = { x, cost: c, p, idx };
  }
  return {
    engine: 'quantum circuit',
    qubits: n,
    rounds,
    gates: n + rounds * (n + 3 * ((n * (n - 1)) / 2) + n),
    states: dist.size,
    circuits,
    expect: best.expect,
    chance: pick.p,
    chosen: problem.routes.filter((_, i) => pick.x[i]).map((r) => r.name),
    x: pick.x,
    cost: pick.cost,
  };
}

// The classical fallback, for problems too big to simulate. Plain simulated annealing,
// and we never call it quantum.
export function anneal(problem, { steps = 60_000, seed = 1 } = {}) {
  const { n, k } = problem;
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let x = new Array(n).fill(0);
  for (let i = 0; i < k; i++) x[i] = 1;
  let c = cost(problem, x), bx = x.slice(), bc = c;
  for (let t = 0; t < steps; t++) {
    const T = 2 * (1 - t / steps) + 1e-6;
    const y = x.slice();
    const i = Math.floor(rnd() * n);
    y[i] ^= 1;
    if (rnd() < 0.5) { const j = Math.floor(rnd() * n); y[j] ^= 1; }
    const cy = cost(problem, y);
    if (cy <= c || rnd() < Math.exp(-(cy - c) / T)) { x = y; c = cy; }
    if (c < bc) { bc = c; bx = x.slice(); }
  }
  return { engine: 'annealer', chosen: problem.routes.filter((_, i) => bx[i]).map((r) => r.name), x: bx, cost: bc };
}

// Every possible choice, for checking the other two are telling the truth. Small n only.
export function bruteForce(problem) {
  const { n } = problem;
  let bx = null, bc = Infinity;
  for (let idx = 0; idx < 1 << n; idx++) {
    const x = bits(idx, n), c = cost(problem, x);
    if (c < bc) { bc = c; bx = x; }
  }
  return { engine: 'brute force', chosen: problem.routes.filter((_, i) => bx[i]).map((r) => r.name), x: bx, cost: bc };
}

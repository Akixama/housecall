import { qubo, quantumPick, bruteForce } from './lib/quantum.mjs';

// Ten routes on a site. Score is how likely he thinks each is hiding something.
// Overlap says two routes run the same code, so walking both teaches him little.
const routes = [
  { name: '/',             score: 0.20, overlap: {} },
  { name: '/about',        score: 0.15, overlap: { '/': 0.6 } },
  { name: '/contact',      score: 0.92, overlap: {} },
  { name: '/contact/sent', score: 0.80, overlap: { '/contact': 0.95 } },
  { name: '/notes/:id',    score: 0.88, overlap: {} },
  { name: '/notes/new',    score: 0.55, overlap: { '/notes/:id': 0.4 } },
  { name: '/api/notes',    score: 0.75, overlap: { '/notes/:id': 0.5 } },
  { name: '/login',        score: 0.70, overlap: {} },
  { name: '/feed.xml',     score: 0.10, overlap: {} },
  { name: '/404',          score: 0.25, overlap: { '/': 0.3 } },
];

const budget = 4;
const p = qubo(routes, budget);
console.log(`${routes.length} routes, he can walk ${budget}.`);
console.log(`Sorting by score alone would send him to: ${[...routes].sort((a,b)=>b.score-a.score).slice(0,budget).map(r=>r.name).join(', ')}`);

const t = Date.now();
const q = quantumPick(p, { rounds: 2, grid: 12 });
const ms = Date.now() - t;
console.log(`\nengine        ${q.engine}, ${q.qubits} qubits, ${q.rounds} rounds`);
console.log(`states        ${q.states} of ${2 ** q.qubits} possible`);
console.log(`he walks      ${q.chosen.join(', ')}`);
console.log(`cost          ${q.cost.toFixed(4)}   (lower is better)`);
console.log(`took          ${ms} ms on this laptop`);

const b = bruteForce(p);
console.log(`\nbrute force   ${b.chosen.join(', ')}`);
console.log(`cost          ${b.cost.toFixed(4)}`);
console.log(Math.abs(b.cost - q.cost) < 1e-9 ? '\nSame answer. The circuit got it right.' : '\nThey differ.');

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qubo, cost, quantumPick, anneal, bruteForce } from '../lib/quantum.mjs';

// A made-up site with routes that overlap, so sorting by score gives the wrong answer.
function site(seed, n) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const routes = Array.from({ length: n }, (_, i) => ({ name: `/r${i}`, score: +(0.2 + rnd()).toFixed(3), overlap: {} }));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) if (rnd() < 0.35) routes[i].overlap[routes[j].name] = +rnd().toFixed(3);
  }
  return routes;
}

test('the budget is kept', () => {
  const p = qubo(site(7, 8), 3);
  const r = quantumPick(p, { rounds: 2, grid: 8 });
  assert.equal(r.x.filter(Boolean).length, 3, 'picked the wrong number of routes');
});

test('the circuit finds what brute force finds', () => {
  let same = 0;
  const runs = 6;
  for (let seed = 1; seed <= runs; seed++) {
    const p = qubo(site(seed, 8), 3);
    const q = quantumPick(p, { rounds: 2, grid: 10 });
    const b = bruteForce(p);
    if (Math.abs(q.cost - b.cost) < 1e-9) same++;
  }
  assert.equal(same, runs, `circuit matched brute force on ${same} of ${runs}`);
});

test('overlap actually changes the answer, so sorting by score is not enough', () => {
  const routes = [
    { name: '/a', score: 0.9, overlap: { '/b': 1 } },
    { name: '/b', score: 0.85, overlap: {} },
    { name: '/c', score: 0.6, overlap: {} },
  ];
  const best = bruteForce(qubo(routes, 2));
  assert.deepEqual(best.chosen.sort(), ['/a', '/c'], 'should drop the duplicate, not the weaker route');
});

test('the annealer agrees on sizes the circuit cannot reach', () => {
  const p = qubo(site(3, 20), 6);
  const a = anneal(p);
  assert.equal(a.x.filter(Boolean).length, 6);
  assert.equal(a.engine, 'annealer');
});

test('it never calls the classical fallback quantum', () => {
  const p = qubo(site(2, 20), 5);
  const r = quantumPick(p, { maxQubits: 16 });
  assert.equal(r.engine, 'annealer');
});

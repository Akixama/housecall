import { test } from 'node:test';
import assert from 'node:assert/strict';
import QuantumCircuit from 'quantum-circuit';
import { qaoa, energies } from '../lib/statevector.mjs';

// Builds the same QAOA circuit with the library, so the two can be compared state by state.
function viaLibrary(n, h, J, gammas, betas) {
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
  const p = new Float64Array(1 << n);
  for (const [idx, a] of Object.entries(c.state)) p[Number(idx)] = a.re * a.re + a.im * a.im;
  return p;
}

test('the fast circuit matches the quantum-circuit library state by state', () => {
  const n = 5;
  let s = 99;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5;
  const h = Array.from({ length: n }, () => +(rnd() * 2).toFixed(4));
  const J = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) J[i][j] = +(rnd()).toFixed(4);

  const gammas = [0.37, 0.81], betas = [0.64, 0.29];
  const mine = qaoa(n, h, J, gammas, betas, energies(n, h, J));
  const theirs = viaLibrary(n, h, J, gammas, betas);

  let worst = 0, total = 0;
  for (let i = 0; i < mine.length; i++) { worst = Math.max(worst, Math.abs(mine[i] - theirs[i])); total += mine[i]; }
  assert.ok(worst < 1e-9, `biggest disagreement was ${worst}`);
  assert.ok(Math.abs(total - 1) < 1e-9, `probabilities summed to ${total}`);
});

test('the probabilities are a real distribution', () => {
  const n = 4, h = [0.5, -0.3, 0.9, -0.1];
  const J = [[0, 0.4, -0.2, 0.1], [0, 0, 0.3, 0], [0, 0, 0, -0.5], [0, 0, 0, 0]];
  const p = qaoa(n, h, J, [0.9], [0.4], energies(n, h, J));
  let sum = 0;
  for (const v of p) { assert.ok(v >= -1e-12, 'negative probability'); sum += v; }
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

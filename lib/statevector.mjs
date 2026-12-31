// The same QAOA circuit as lib/quantum.mjs runs through the quantum-circuit library,
// written out on a flat array of amplitudes so the parameter search is quick.
//
// It is not a shortcut around the physics: the gates are the same gates, applied in the
// same order. test/statevector.test.mjs checks this agrees with the library's own
// simulator amplitude by amplitude, and the real run puts the chosen parameters back
// through the library before we report anything.

// Phase separator exp(-i g E) where E is the Ising energy of each basis state, then
// an RX(2b) mixer on every qubit. Returns the probabilities over all 2^n states.
export function qaoa(n, h, J, gammas, betas, energy) {
  const N = 1 << n;
  let re = new Float64Array(N), im = new Float64Array(N);
  const amp = 1 / Math.sqrt(N);
  re.fill(amp); // |+>^n

  const nre = new Float64Array(N), nim = new Float64Array(N);
  for (let r = 0; r < gammas.length; r++) {
    const g = gammas[r], b = betas[r];
    // cost phase: diagonal, so just a rotation of each amplitude
    for (let i = 0; i < N; i++) {
      const c = Math.cos(g * energy[i]), s = Math.sin(g * energy[i]);
      const a = re[i], d = im[i];
      re[i] = a * c + d * s;
      im[i] = d * c - a * s;
    }
    // mixer: RX(2b) on each qubit, one qubit at a time
    const cb = Math.cos(b), sb = Math.sin(b);
    for (let q = 0; q < n; q++) {
      const bit = 1 << q;
      for (let i = 0; i < N; i++) {
        const j = i ^ bit;
        if (j < i) continue;
        const ar = re[i], ai = im[i], br = re[j], bi = im[j];
        // [[cos b, -i sin b], [-i sin b, cos b]]
        nre[i] = ar * cb + bi * sb; nim[i] = ai * cb - br * sb;
        nre[j] = br * cb + ai * sb; nim[j] = bi * cb - ar * sb;
      }
      for (let i = 0; i < N; i++) { re[i] = nre[i]; im[i] = nim[i]; }
    }
  }
  const p = new Float64Array(N);
  for (let i = 0; i < N; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

// Ising energy of every basis state: E = sum h_i z_i + sum J_ij z_i z_j, z = +1 for bit 0.
export function energies(n, h, J) {
  const N = 1 << n, E = new Float64Array(N);
  for (let idx = 0; idx < N; idx++) {
    const z = new Int8Array(n);
    for (let i = 0; i < n; i++) z[i] = (idx >> i) & 1 ? -1 : 1;
    let e = 0;
    for (let i = 0; i < n; i++) {
      e += h[i] * z[i];
      for (let j = i + 1; j < n; j++) e += J[i][j] * z[i] * z[j];
    }
    E[idx] = e;
  }
  return E;
}

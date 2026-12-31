import { scout } from './lib/scout.mjs';
import { qubo, quantumPick, bruteForce } from './lib/quantum.mjs';

const site = process.argv[2];
const budget = Number(process.argv[3] || 4);
if (!site) { console.error('usage: node plan.mjs https://yoursite.com [budget]'); process.exit(1); }

console.log(`walking ${site} ...`);
const s = await scout(site, { pages: 30 });
console.log(`${s.fetched} pages read, ${s.failed} failed, ${s.routes.length} routes:\n`);
for (const r of s.routes) {
  console.log(`  ${r.score.toFixed(2)}  ${r.name.padEnd(28)} ${r.pages} page(s)` +
    `${r.forms ? `, ${r.forms} form` : ''}${r.inputs ? `, ${r.inputs} input` : ''}` +
    `${r.params.length ? `, ?${r.params.join('&')}` : ''}`);
}

const top = s.routes.slice(0, 14);
const p = qubo(top, Math.min(budget, top.length));
const t = Date.now();
const q = quantumPick(p);
console.log(`\nby score alone   ${top.slice(0, budget).map((r) => r.name).join(', ')}`);
console.log(`\n${q.engine}: ${q.qubits ?? '-'} qubits, ${q.circuits ?? '-'} circuits, ${Date.now() - t} ms`);
console.log(`he walks         ${q.chosen.join(', ')}`);
if (top.length <= 18) {
  const b = bruteForce(p);
  console.log(`brute force      ${b.chosen.join(', ')}`);
  const same = q.chosen.join() === b.chosen.join();
  console.log(Math.abs(b.cost - q.cost) < 1e-9
    ? (same ? 'match: same routes, same cost.' : `match on cost (${q.cost.toFixed(4)}), different tie — several picks are equally good here.`)
    : `WORSE: circuit ${q.cost.toFixed(4)} vs best ${b.cost.toFixed(4)}`);
}

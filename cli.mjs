// Housecall from the terminal: walk a site you own, print what he finds and the patches he
// proposes. Nothing is written unless you pass --sign with the patch numbers to apply.
//
//   node cli.mjs <site> <code-folder> [budget] [--sign 1,2]
//
// It uses your own Claude (your plan or credits). Set HOUSECALL_MODEL to pick the model.
import { Run } from './lib/run.mjs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--sign') flags.sign = (args[++i] || '').split(',').map((n) => parseInt(n, 10) - 1);
  else pos.push(args[i]);
}
const [site, folder, budgetArg] = pos;
if (!site || !folder) {
  console.error('usage: node cli.mjs <site> <code-folder> [budget] [--sign 1,2]');
  process.exit(1);
}

const run = new Run({ site, root: resolve(folder), budget: budgetArg ? Number(budgetArg) : 4, maxMoves: 12 });
run.watchers.add((e) => {
  if (e.type === 'scouted') console.log(`\nscouted ${e.fetched} pages, ${e.routes.length} routes`);
  else if (e.type === 'chosen') console.log(`${e.engine}: ${e.qubits} qubits, ${e.circuits} circuits -> ${e.rooms.join(', ')}\n`);
  else if (e.type === 'move' && e.action !== 'patch') console.log(`  [${e.room}] ${e.action}: ${e.think}`);
  else if (e.type === 'finding') console.log(`\n  !! ${e.class.toUpperCase()} in ${e.room}\n     ${e.why}\n`);
  else if (e.type === 'patch') console.log(`\n  ~~ patch for ${e.file}:\n${e.diff}\n`);
  else if (e.type === 'broke') console.log(`broke: ${e.why}`);
});
await run.go();

console.log(`\n=== ${run.findings.length} findings, ${run.patches.length} patches ===`);
run.patches.forEach((p, i) => console.log(`  [${i + 1}] ${p.file} — ${p.why}`));

if (flags.sign) {
  for (const i of flags.sign) {
    if (i < 0 || i >= run.patches.length) { console.log(`no patch ${i + 1}`); continue; }
    await run.signPatch(i);
    console.log(`signed [${i + 1}] into ${run.patches[i].file}`);
  }
} else if (run.patches.length) {
  console.log(`\nnothing was written. to apply: --sign ${run.patches.map((_, i) => i + 1).join(',')}`);
}
process.exit(0);

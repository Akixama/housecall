# Housecall

Housecall points Claude at a site you own, but not plain Claude. It has a security playbook built in, so it behaves like someone who knows how attackers actually break in. It walks the pages, finds real holes (XSS, IDOR, no rate limit), and writes the fix straight into the code. Nothing changes until you approve the diff. A quantum circuit picks which pages it checks (like picking the 4 riskiest-looking pages to check). It runs on your own machine, on your own Claude.

Nothing is hosted. Nothing leaves the laptop.

## What it does

You give it two things: a site you own, and the folder its code lives in. Then:

1. **It scouts the site.** Fetches the pages, follows the links, and writes down what each route holds: forms, inputs, ids in the address, API endpoints.
2. **A quantum circuit picks the rooms.** It can't walk fifty routes with a handful of moves, and the routes overlap, and two pages running the same code teach it nothing twice. Choosing the best few under a budget with overlap is a real combinatorial problem, so it goes to a QAOA circuit, one qubit per route. (More on this below. It is not a decoration.)
3. **The operator walks the chosen rooms.** It types what nobody is meant to type, changes the id in the address to see whose data comes back, reads exactly what the page returns. When something is genuinely broken it names it: XSS, IDOR, no rate limit.
4. **It patches the file.** It opens the source, finds the line, and writes the fix as a diff. The diff goes into your code only when you press **Sign it**, and one button puts it back.

The operator can't delete, can't deploy, can't push, and can't touch a file outside the folder you handed over.

## Run it

You need [Node](https://nodejs.org) 22 or newer, Chrome or Edge, and Claude Code signed in.

To get Claude Code on Windows, in PowerShell:

    irm https://claude.ai/install.ps1 | iex

On a Mac or Linux:

    curl -fsSL https://claude.ai/install.sh | bash

Then:

    git clone https://github.com/Akixama/housecall
    cd housecall
    npm install
    node server.mjs

Open http://localhost:4142, type the site and the folder its code is in, and press **Send him in**. Watch it work. Patches arrive on the right; sign the ones you want.

Only point it at a site you own. On your own machine, it has your permissions. That is the point, and the reason it will only ever touch the one folder you name.

## The quantum layer, honestly

This is the part most "quantum AI" projects lie about, so here is exactly what is and isn't true.

Picking the best `k` routes out of `n`, under a budget, where routes overlap, is written as a **QUBO**, converted to an **Ising Hamiltonian**, and solved with **QAOA on a real quantum circuit**: Hadamards, RZ, RZZ and RX gates, run on a statevector simulator on your own machine ([`lib/quantum.mjs`](lib/quantum.mjs), [`lib/statevector.mjs`](lib/statevector.mjs)).

- It is a **genuine circuit**, not the word "quantum" bolted onto a loop. The gates are real and the test suite checks the fast statevector matches the [`quantum-circuit`](https://www.npmjs.com/package/quantum-circuit) library's own simulator amplitude by amplitude, to better than 1e-9.
- It is a **simulator**, run on your CPU, not quantum hardware. That is honest and free, and for this size a laptop handles it in milliseconds. A simulator runs the real maths of the circuit; it just isn't a physical quantum computer.
- Above 16 routes a laptop can't simulate the statevector, so it **falls back to classical simulated annealing and says so in the output**. A test checks it never labels the fallback "quantum".
- No quantum computer beats a classical one at this today, and this project does not claim otherwise. The circuit is here because the problem genuinely has the shape QAOA is built for, and because every number on the screen should survive someone opening the repo.

Run `node demo.mjs` to see the circuit pick routes on a made-up site and match a brute-force check.

## What it costs

Every run uses your Claude plan, or your API credits if that's how you signed in. The operator is a `claude` process on your machine. Sonnet is the default and reads cleanly; Haiku is far cheaper. Set the model in PowerShell:

    $env:HOUSECALL_MODEL='claude-haiku-5-5'; node server.mjs

On a Mac or Linux:

    HOUSECALL_MODEL=claude-haiku-5-5 node server.mjs

There is no hosting. It runs while your terminal is open and stops when you close it.

## Try it on the demo

The repo ships a small site with three real, deliberate bugs ([`demo-patient/`](demo-patient/)): a reflected XSS, an IDOR, and a missing rate limit. In one terminal:

    node demo-patient/server.mjs

Then in the board, point it at `http://127.0.0.1:5055` with the folder `demo-patient`. The operator finds the planted bugs for real and patches the real file. Nothing is faked: the bugs are genuinely there, and it genuinely fixes them.

## Settings

Set these the same way as `HOUSECALL_MODEL`.

- `HOUSECALL_MODEL`: the model. Default `claude-sonnet-5-6`.
- `HOUSECALL_EFFORT`: `low`, `medium` or `high`. Default `medium`, or `high` on Haiku.
- `PORT`: where the board runs. Default 4142.

## Good to know

- It only submits forms and writes files on the site and folder you hand it. It cannot reach anything else on your machine or network.
- Patches are proposals until you sign. The original is copied aside first, so **Put it back** restores it exactly.
- It can be wrong. Read a finding before you sign its patch.
- Runs are saved under `runs/` on your computer.
- `npm test` uses a scripted stand-in for Claude, so it is free.

MIT licence.

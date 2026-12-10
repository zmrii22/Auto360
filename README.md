# AutoLine 360 · OLF-4

**A browser-based oral liquid filling and capping line: a deterministic PackML virtual controller, an ISA-101-style operator HMI, a 3D machine view, a GMP batch-record layer and an automated virtual FAT.**

> **SIMULATED MACHINE — NOT CONNECTED TO INDUSTRIAL HARDWARE.**
> Everything runs in the browser. Nothing here controls, scans or connects to real equipment.
> The IEC 61131-3 Structured Text package is **uncompiled**: `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.
> The audit trail and e-signatures illustrate 21 CFR Part 11 / EU GMP Annex 11 ideas. This is **not a validated computerised system**, and the demo passwords are published on purpose.

![Overview, producing](docs/evidence/screenshots/02-overview-execute.png)

## The machine

OLF-4 is a fictional 4-head linear monoblock for oral liquids (syrups, suspensions, oral solutions) in plastic or glass bottles. The machine moves intermittently: one index moves the bottle train four pitches, so every group of four bottles advances one station.

```
infeed → tare-in weigh → fill (4 servo pumps) → cap (4 spindles) → tare-out weigh → cap vision → reject / discharge → outfeed
```

| Recipe | Product | Fill | Tolerance | Ideal rate |
|---|---|---|---|---|
| R-100 | Paracetamol oral suspension 120 mg/5 mL | 60 mL | ± 1.5 % | 160 bpm |
| R-200 | Cough syrup | 100 mL | ± 1.5 % | 120 bpm |
| R-300 | Oral rehydration solution | 200 mL | ± 1.0 % | 80 bpm |

Recipes, weights and timings are plausible demonstration values, not data for a real product or machine.

## What it does

- **Virtual controller** (`packages/controller`), a 20 ms fixed scan:
  - PackML state model (ISA-TR88.00.02), with PRODUCTION and MAINTENANCE modes
  - machine cycle WAIT → INDEX → SETTLE → WORK, with the fill, cap and reject stations working in parallel
  - a 7 × 4 shift register that tracks every bottle by head
  - no-bottle-no-fill
  - tare-in / tare-out check-weighing: net = gross − tare − nominal cap mass
  - closed-loop weight control per nozzle, with a generation number for dead time
  - reject verification (chute sensor within 800 ms) and outfeed count verification
  - 22 alarms, each with an action: ABORT, HOLD, SUSPEND or none
  - line clearance after an abort
- **Plant model** (`packages/mechanics`), seeded and deterministic: index servo, nozzle beam, servo pumps with bias, noise and drift, capper and torque, load cells with settling, product tank, cap chute, infeed and outfeed, 20 injectable faults.
- **GMP layer** (`packages/simulation/src/gmp.ts`), the SCADA/MES side:
  - users and roles (Operator, Supervisor, Administrator), with lockout after 3 failed attempts
  - a SHA-256 hash-chained audit trail
  - batches and the electronic batch record: reconciliation, deviations, setpoint changes with reasons
  - e-signatures "performed" and "released"; the releaser must be a different person
  - OEE
- **HMI** (`apps/web`): React + React Three Fiber, 13 screens:
  - Operator: a plain-language screen for shop-floor staff, with "What to do now" steps, one action button per step, a station strip with pictograms and alarms in plain words
  - Overview: 3D line, command rail, guidance, permissives, batch, alarms
  - PLC online: a simulated IDE-style online view of the ST program, with a POU tree, live values beside variables, the active CASE step, a ladder view of the output rungs and a watch table. It is not connected to a PLC and does not execute the ST.
  - Line: the shift register as the controller sees it
  - Batch: the electronic batch record and signatures
  - Quality: fill-weight chart, Cpk, OEE, reject Pareto
  - Maintenance: mode and jogs
  - I/O, Alarms, Audit, Settings, FAT runner, Architecture

  Clicking any 3D component opens its rating plate: tags, live signals, alarms and ST block.
- **Virtual FAT**: 24 scenarios with assertions, seeds, state sequences and evidence IDs; CSV/JSON export.
- **Deterministic replay**: save a trace (passwords redacted) and replay it to the same logical hash.
- **ST package** (`plc/codesys`): 15 files mirroring the TS blocks, with a compile checklist and a list of known differences.

## Try it

Log in with a demo account (the login dialog has buttons to fill them in):

| User | Password | Role | Can |
|---|---|---|---|
| `op1` | `op1234` | Operator | run the line, create batches, sign "performed" |
| `sup1` | `sup1234` | Supervisor | the above, plus setpoints, maintenance and release |
| `adm1` | `adm1234` | Administrator | unlock accounts only |

Then: Batch → create → Overview → Reset → Start. Settings → Test mode shows the fault-injection panel.

## Run it (no admin rights needed)

Requires Node.js 20.19+ (a user-mode install is fine).

```
npm ci
npm run dev          # http://127.0.0.1:5173
```

## Verify it

| Command | What it does | Last result (2026-12-10) |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit`, strict | 0 errors |
| `npm run lint` | ESLint (typescript-eslint, react-hooks) | 0 problems |
| `npm test` | Vitest: contracts, controller, plant, GMP layer, replay, 24 FAT | 94/94 passed |
| `npm run fat:report` | Writes `docs/evidence/fat/olf4_fat_*.csv/json` | 24/24 PASS (virtual) |
| `npm run build` | Static production build to `apps/web/dist` | OK |
| `npm run test:e2e` | Playwright against the local build, using the installed Microsoft Edge | 28/28 passed (2026-12-10) |
| `npm run test:live` | The E2E tests + 5 deployment checks against https://zmrii22.github.io/Auto360/ | 28/28 passed (2026-12-08, Edge; before the Operator and PLC pages, re-run after deploying) |
| `npm run verify` | typecheck + lint + test + build | OK |

E2E uses `channel: 'msedge'`, so no browser download is needed. In CI it uses Chromium (`PW_CHANNEL=chromium`).

## Repository

```
apps/web/                 React HMI + R3F 3D line (Vite)
packages/contracts/       I/O image, alarms, recipes, setpoints, commands, GMP and snapshot types
packages/controller/      VirtualController, AlarmManager, primitives
packages/mechanics/       Plant model, seeded RNG
packages/simulation/      Fixed-tick Simulation, GMP layer, SHA-256, trace/replay, scenarios, FAT
plc/codesys/              IEC 61131-3 ST sources (NOT COMPILER VERIFIED)
plc/*.csv|json            Generated I/O dictionary, alarm matrix, recipes; example Modbus map
docs/                     SRS, I/O, sequence, alarms, HMI, FAT, SAT, risk, comms, reports
docs/evidence/            FAT results and E2E screenshots
tests/e2e/                Playwright browser tests
scripts/                  FAT report and PLC artifact export
```

## Documents

[01 SRS](docs/01-SRS.md) · [02 I/O list](docs/02-IO-LIST.md) · [03 Sequence](docs/03-SEQUENCE.md) · [04 Alarm matrix](docs/04-ALARM-MATRIX.md) · [05 HMI screens](docs/05-HMI-SCREENS.md) · [06 FAT plan + report](docs/06-FAT-PLAN.md) · [07 SAT checklist](docs/07-SAT-CHECKLIST.md) · [08 Risk & safety limits](docs/08-RISK-AND-SAFETY-LIMITS.md) · [09 Communications](docs/09-COMMUNICATIONS.md) · [10 Programming report](docs/10-PROGRAMMING-REPORT.md) · [11 Backup & restore](docs/11-BACKUP-RESTORE.md) · [12 PLC validation status](docs/12-PLC-VALIDATION-STATUS.md) · [Deployment runbook](docs/DEPLOYMENT-RUNBOOK.md) · [Interview guide](docs/INTERVIEW-GUIDE.md) · [Real-life guide](docs/REAL-LIFE-GUIDE.md) · [Standards alignment note](docs/ISO-ALIGNMENT.md) · [Implementation status](docs/IMPLEMENTATION_STATUS.md)

## Constraints this was built under

The build machine is a restricted Windows laptop without administrator rights:
- no Docker, WSL, services or system-wide installs
- no CODESYS or TwinCAT

So the ST is source only, and is labelled that way everywhere. Missing tools are reported as **BLOCKED**, never as passed.

## Safety and compliance

- This is not a safety system. The simulated E-stop and guard doors are **status feedback only**. A real machine needs hard-wired, rated safety functions designed from a risk assessment.
- No electrical wiring is specified.
- Nothing here is GMP-validated. See [08 Risk & safety limits](docs/08-RISK-AND-SAFETY-LIMITS.md).

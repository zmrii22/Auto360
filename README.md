# AutoLine 360

**A browser-based conveyor sorting cell with a deterministic virtual controller, an ISA-101-style operator HMI, a 3D machine view and an automated virtual FAT.**

> **SIMULATED MACHINE — NOT CONNECTED TO INDUSTRIAL HARDWARE.**
> Everything runs in the browser. Nothing here controls, scans or connects to real equipment.
> The IEC 61131-3 Structured Text package is **uncompiled**: `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.

![Overview, running](docs/evidence/screenshots/02-overview-running.png)

## What it does

- **Virtual controller** (`packages/controller`), a 20 ms fixed scan with:
  - an IDLE / PRECHECK / RUNNING / STOPPING / FAULT sequence
  - edge-triggered START
  - latched faults that never auto-restart
  - separate acknowledge and reset
  - encoder-based FIFO tracking, with counting only on exit-sensor confirmation
  - 14 ISA-18.2-style alarms
- **Plant model** (`packages/mechanics`), seeded and deterministic:
  - VFD ramps, feeder and photoeyes
  - pneumatic diverters with stroke time and feedback
  - lanes and bins
  - 13 injectable faults
- **HMI** (`apps/web`): React + React Three Fiber, 9 screens:
  - Overview
  - Auto cycle
  - Manual
  - I/O diagnostics
  - Alarms
  - Production
  - Configuration
  - FAT runner
  - Architecture

  Clicking any 3D component opens its rating plate (tags, live signals, alarms, ST block).
- **Virtual FAT**: 18 scenarios with assertions, seeds, state sequences and evidence IDs; CSV/JSON export.
- **Deterministic replay**: save a trace and replay it to the same logical hash.
- **ST package** (`plc/codesys`): 13 files mirroring the TS blocks one to one, with a compile checklist and a list of known differences.

## Run it (no admin rights needed)

Requires Node.js 20.19+ (a user-mode install is fine).

```
npm ci
npm run dev          # http://127.0.0.1:5173
```

## Verify it

| Command | What it does | Last result (2026-12-08) |
|---|---|---|
| `npm run typecheck` | `tsc --noEmit`, strict | 0 errors |
| `npm run lint` | ESLint (typescript-eslint, react-hooks) | 0 problems |
| `npm test` | Vitest: controller, tracking, alarms, plant, replay, 18 FAT | 94/94 passed |
| `npm run fat:report` | Writes `docs/evidence/fat/*.csv/json` | 18/18 PASS (virtual) |
| `npm run build` | Static production build to `apps/web/dist` | OK |
| `npm run test:e2e` | Playwright against the local build, using the installed Microsoft Edge | 22/22 passed |
| `npm run test:live` | Same 22 tests + 5 deployment checks against https://zmrii22.github.io/Auto360/ | 27/27 passed |
| `npm run verify` | typecheck + lint + test + build | OK |

E2E uses `channel: 'msedge'`, so no browser download is needed. In CI it uses Chromium (`PW_CHANNEL=chromium`).

## Repository

```
apps/web/                 React HMI + R3F 3D cell (Vite)
packages/contracts/       I/O image, alarms, config, commands, snapshot types
packages/controller/      VirtualController, AlarmManager, ProductTracker, Diverter, primitives
packages/mechanics/       Plant model, seeded RNG
packages/simulation/      Fixed-tick Simulation, trace/replay, scenarios, FAT
plc/codesys/              IEC 61131-3 ST sources (NOT COMPILER VERIFIED)
plc/*.csv|json            Generated I/O dictionary, alarm matrix; example Modbus map
docs/                     SRS, I/O, sequence, alarms, HMI, FAT, SAT, risk, comms, reports
docs/evidence/            FAT results and E2E screenshots
tests/e2e/                Playwright browser tests
scripts/                  FAT report and PLC artifact export
```

## Documents

[01 SRS](docs/01-SRS.md) · [02 I/O list](docs/02-IO-LIST.md) · [03 Sequence](docs/03-SEQUENCE.md) · [04 Alarm matrix](docs/04-ALARM-MATRIX.md) · [05 HMI screens](docs/05-HMI-SCREENS.md) · [06 FAT plan + report](docs/06-FAT-PLAN.md) · [07 SAT checklist](docs/07-SAT-CHECKLIST.md) · [08 Risk & safety limits](docs/08-RISK-AND-SAFETY-LIMITS.md) · [09 Communications](docs/09-COMMUNICATIONS.md) · [10 Programming report](docs/10-PROGRAMMING-REPORT.md) · [11 Backup & restore](docs/11-BACKUP-RESTORE.md) · [12 PLC validation status](docs/12-PLC-VALIDATION-STATUS.md) · [Deployment runbook](docs/DEPLOYMENT-RUNBOOK.md) · [Interview guide](docs/INTERVIEW-GUIDE.md) · [ISO alignment note](docs/ISO-ALIGNMENT.md) · [Implementation status](docs/IMPLEMENTATION_STATUS.md)

## Constraints this was built under

The build machine is a restricted Windows laptop without administrator rights:
- no Docker, WSL, services or system-wide installs
- no CODESYS or TwinCAT

So the ST is source only, and is labelled that way everywhere. Missing tools are reported as **BLOCKED**, never as passed.

## Safety

This is not a safety system. The simulated E-stop is **not safety-rated**; a real machine needs hard-wired, rated safety functions designed from a risk assessment. No electrical wiring is specified. See [08 Risk & safety limits](docs/08-RISK-AND-SAFETY-LIMITS.md).

# 10 · Programming report

| Field | Value |
|---|---|
| Project | AutoLine 360 |
| Revision | 0.1.0 (initial implementation) |
| Date | 2026-12-08 |
| Scope | Mode A: TS virtual controller, plant model, HMI, 3D cell, virtual FAT, ST source package |
| PLC status | `PLC_RUNTIME_VALIDATION=NOT_VERIFIED` |

## Changes in this revision

- `packages/contracts`: I/O image and dictionary, 14-alarm catalogue, config limits and timing, command union with structural validation, snapshot and trace types.
- `packages/controller`: deterministic `VirtualController`. Blocks:
  - IEC-style RTrig/FTrig/Ton/Ctu primitives
  - AlarmManager (ISA-18.2 lifecycle)
  - Diverter step chain
  - ProductTracker (encoder FIFO)
  - ExitDebounce
- `packages/mechanics`: seeded plant model, covering:
  - VFD ramps and STO-like drive-ready loss
  - feeder, photoeyes, class sensor
  - cylinders with stroke time
  - gravity lanes and bins
  - 13 fault kinds
- `packages/simulation`: fixed-tick `Simulation`, trace and logical hash, replay, 5 scenarios, 18 FAT scenarios with CSV/JSON export.
- `apps/web`: React 19 + React Three Fiber HMI, 9 screens, procedural 3D cell, test panel, F2–F5 shortcuts, reduced motion.
- `plc/codesys`: 13 ST source files (3 DUT, 3 GVL, 6 FB, 1 PRG); generated I/O and alarm CSV/JSON; example Modbus map.
- Tooling: ESLint (typescript-eslint + react-hooks), Vitest, Playwright (local Edge), GitHub Actions CI and Pages deploy.

## Verification performed (actual commands, this machine)

| Command | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 problems |
| `npm test` | 94/94 passed |
| `npm run fat:report` | 18/18 PASS (virtual) |
| `npm run build` | built (one JS chunk ≈ 1.36 MB, 374 kB gzip) |
| `npm run test:e2e` | 7/7 passed (Microsoft Edge via Playwright `channel: msedge`) |

## Defects found and fixed during verification

| Found by | Defect | Fix |
|---|---|---|
| Unit test | Batch stop cut off the last product before it reached the reject bin | 1.5 s run-out after target reached |
| Unit test | Lane-full decision at classification let extra products into a full lane | Decision moved to the diverter (reroute) |
| Unit test | Latched detection alarms could never reset (condition re-asserted) | Raised as events at detection; reset blockers check diverter home |
| E2E | Test panel covered START/RESET | Panel docks left |
| E2E | drei `<Html>` labels threw `removeChild` on leaving Overview | Labels portal into a layer the scene owns |
| Visual review | Header text double-encoded (PowerShell 5.1 ANSI read) | File re-encoded as UTF-8 |
| Visual review | Trend chart labels overlapped at zero; uneven ticks | Empty state, nice tick steps, label spreading |

## Known limitations

- ST not compiled; six known TS/ST differences are listed in `plc/README.md`.
- Rendering performance is not profiled (NFR-003 target not measured).
- The web bundle is not code-split.
- No persistence beyond trace files and display preferences (localStorage). Reload starts a fresh simulation, by design (NFR-005).

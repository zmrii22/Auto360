# 06 · FAT plan and virtual FAT report

> **Scope: VIRTUAL_SIMULATION_ONLY.** These results come from the TypeScript simulator. They are **not** a factory acceptance test on equipment, not a SAT, and say nothing about a real PLC (`PLC_RUNTIME_VALIDATION=NOT_VERIFIED`).

## Method

- Each scenario builds its own seeded `Simulation` (fixed 20 ms tick), drives it only through commands and plant fault injection, and records assertions.
- A scenario passes **only if every recorded assertion passed**. There is no manual override.
- Each result carries the scenario seed, the observed state sequence, the logical trace hash and an evidence ID `EV-<id>-<hash>`.

## How to run

| Route | Command | Output |
|---|---|---|
| Unit-test gate | `npm run fat` | Vitest asserts all 18 pass |
| Evidence files | `npm run fat:report` | `docs/evidence/fat/autoline360_fat_results.csv`, `autoline360_fat_report.json` |
| In the browser | FAT runner screen → Run all 18 | same data, exportable as CSV/JSON |
| Browser E2E | `npm run test:e2e` | Playwright runs the FAT screen and checks for 18/18 |

## Results: run of 2026-12-08 (`npm run fat:report`)

| ID | Scenario | Req | Expected | Result | Actual | Evidence |
|---|---|---|---|---|---|---|
| FAT-01 | Healthy start | FR-002 | PRECHECK then RUNNING; feeder and conveyor enabled | PASS | 9/9 · final RUNNING | `EV-FAT-01-7790e002` |
| FAT-02 | Normal stop | FR-003 | Feeder off, controlled stop, IDLE | PASS | 7/7 · final IDLE | `EV-FAT-02-1cf8fb2b` |
| FAT-03 | Class A sorting | FR-007/8/9 | One confirmed A, no duplicates | PASS | 8/8 · final IDLE | `EV-FAT-03-32596408` |
| FAT-04 | Class B sorting | FR-007/8/9 | One confirmed B, no duplicates | PASS | 8/8 · final IDLE | `EV-FAT-04-608f0a23` |
| FAT-05 | Unknown class | FR-010 | Reject count +1 | PASS | 8/8 · final IDLE | `EV-FAT-05-e0174ec0` |
| FAT-06 | 100 seeded items | FR-006/9, NFR-001 | Counts match ground truth; no duplicates | PASS | 11/11 · truth A/B/other 37/43/20 | `EV-FAT-06-1403bddf` |
| FAT-07 | Conveyor jam | FR-004, FR-014 | ALM-005, outputs off, no auto restart | PASS | 10/10 · recovered to IDLE | `EV-FAT-07-1ee0c20a` |
| FAT-08 | Drive fault | FR-004/5 | ALM-003, outputs off, latched | PASS | 8/8 · final FAULT [ALM-003] | `EV-FAT-08-a3d4450e` |
| FAT-09 | Low air | FR-014 | ALM-004, belt stops | PASS | 5/5 · final FAULT [ALM-004] | `EV-FAT-09-c468c405` |
| FAT-10 | Guard interrupted | FR-004/5 | ALM-002; reset alone does not restart | PASS | 9/9 · restarted only by fresh START | `EV-FAT-10-d7535ffc` |
| FAT-11 | Photoeye stuck | FR-014 | ALM-006 after 2.5 s dwell | PASS | 5/5 · final FAULT [ALM-006] | `EV-FAT-11-0d9083fd` |
| FAT-12 | Diverter timeout | FR-014 | ALM-007 naming the actuator | PASS | 6/6 · final FAULT [ALM-007] | `EV-FAT-12-dc28d920` |
| FAT-13 | Heartbeat stale | FR-014, NFR-005 | Disconnected, safe outputs | PASS | 8/8 · recovered to IDLE | `EV-FAT-13-5aca2a39` |
| FAT-14 | Held START / double click | FR-002 | One transition only | PASS | 5/5 | `EV-FAT-14-0b5c0822` |
| FAT-15 | Recovery | FR-005 | RESET → IDLE; fresh START needed | PASS | 5/5 · restarted only by fresh START | `EV-FAT-15-eab459b3` |
| FAT-16 | Seeded replay | FR-016, NFR-001 | Identical logical trace | PASS | 4/4 · hash 70281ac7 both runs | `EV-FAT-16-c19c8a16` |
| FAT-17 | Manual jog in AUTO | FR-001, FR-023 | Rejected, no action | PASS | 7/7 | `EV-FAT-17-188a9c74` |
| FAT-18 | Invalid speed | FR-022 | Rejected with explanation, no state change | PASS | 9/9 · ALM-012 raised | `EV-FAT-18-f5ec1f29` |

**18/18 PASS (virtual).** The evidence IDs change whenever the logic changes, because they include the trace hash. Regenerate them with `npm run fat:report`.

## Related automated evidence

- 94 Vitest unit tests, including all 18 FAT scenarios as tests (`packages/*/test`).
- 7 Playwright browser tests against the production build in Microsoft Edge (`tests/e2e/hmi.spec.ts`):
  - START, count, STOP
  - drive fault with refused and accepted RESET
  - all 9 screens render with no console errors
  - I/O filter
  - FAT runner 18/18
  - mobile layout

## What it would take to make this a real FAT

1. Compile and run the ST on a real PLC runtime ([12-PLC-VALIDATION-STATUS](12-PLC-VALIDATION-STATUS.md)).
2. Run the same 18 scenarios against it, with the I/O simulated or on a test rig.
3. Compare the state sequences and counts against this report.
4. Have the results witnessed and signed by the customer and the integrator.

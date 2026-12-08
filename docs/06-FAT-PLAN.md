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

## Browser test cases

`tests/e2e/operations.spec.ts`: operator paths through the real HMI controls. Each runs locally (`npm run test:e2e`) and against the published site (`npm run test:live`).

| ID | Case | Traces to |
|---|---|---|
| TC-01 | Double-clicked START gives exactly one IDLE → PRECHECK transition | FR-002, FAT-14 |
| TC-02 | F2 starts, F3 stops | FR-024 |
| TC-03 | STOP drops the feeder at once; belt reaches standstill, then IDLE | FR-003 |
| TC-04 | Sim E-stop → FAULT, ALM-001, motion outputs off, red lamp | FR-004 |
| TC-05 | ACK silences the buzzer but leaves the machine in FAULT | FR-005 |
| TC-06 | Nav badge counts unacknowledged alarms; Alarms page lists them | FR-013 |
| TC-07 | Jam → ALM-005; after recovery stays IDLE | FAT-07 |
| TC-08 | Jog disabled in AUTO, with the reason given | FR-001, FAT-17 |
| TC-09 | Jog in MANUAL extends the diverter and returns it home | FR-023 |
| TC-10 | Mode change refused while running | FR-001 |
| TC-11 | Speed 5 m/s previewed as out of range, refused, old value kept, ALM-012 | FR-022, FAT-18 |
| TC-12 | Speed 0.6 m/s accepted; drive reference follows | FR-022 |
| TC-13 | Trace downloads and replays to the recorded hash | FR-016, NFR-001 |
| TC-14 | Pause freezes sim time; Tick advances exactly one 20 ms scan | NFR-002 |
| TC-15 | Every screen opens directly from its URL | FR-012 |

`tests/live/deployment.spec.ts`: checks on the published site only (`npm run test:live`).

| ID | Case |
|---|---|
| LV-01 | Served over HTTPS; title, description and badge say simulation |
| LV-02 | Every asset loads from the same origin under `/Auto360/`, with no failed responses |
| LV-03 | No WebSocket and no API calls while the machine runs (static only) |
| LV-04 | A deep link survives a full reload |
| LV-05 | A reload starts a fresh simulation in IDLE (NFR-005) |

Last run (2026-12-08): local 22/22, live 27/27.

## What it would take to make this a real FAT

1. Compile and run the ST on a real PLC runtime ([12-PLC-VALIDATION-STATUS](12-PLC-VALIDATION-STATUS.md)).
2. Run the same 18 scenarios against it, with the I/O simulated or on a test rig.
3. Compare the state sequences and counts against this report.
4. Have the results witnessed and signed by the customer and the integrator.

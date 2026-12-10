# 10 · Programming report

| Field | Value |
|---|---|
| Project | AutoLine 360 · OLF-4 oral liquid filling and capping line |
| Revision | 0.2.0 (rebuild from the conveyor sorting cell to OLF-4) |
| Date | 2026-12-08 |
| Scope | In-browser simulation: TS virtual controller, plant model, GMP layer, HMI, 3D line, virtual FAT, ST source package |
| PLC status | `PLC_RUNTIME_VALIDATION=NOT_VERIFIED` |

## Changes in this revision

The previous machine (a conveyor sorting cell) was replaced as a whole. Nothing of its process logic remains.

- `packages/contracts`
  - 72 logical I/O points (36 DI, 13 AI, 19 DO, 4 AO).
  - 22 alarms with ABORT / HOLD / SUSPEND / NONE actions and latching.
  - 3 recipes, 4 validated setpoints, controller timing.
  - 7-station layout, command union, snapshot types, GMP types (roles, permissions, audit entry, batch record, signatures, reconciliation).
- `packages/controller`
  - PackML state machine (15 states) with PRODUCTION / MAINTENANCE modes.
  - Machine cycle WAIT → INDEX → SETTLE → WORK; 7 × 4 shift register.
  - Fill (dive, dose, up), cap (down, spin, up), tare-in, tare-out and vision stations.
  - Closed-loop weight control per nozzle with correction generations and a ±6 % clamp.
  - Reject and outfeed confirmation, line clearance, jogs, stack light, OEE time accounting.
- `packages/mechanics`: seeded plant model with index servo, nozzle beam, servo pumps with per-nozzle bias, capper, load cells with settle noise, vision, reject pushers and chute, outfeed, buffer tank; 20 fault kinds, 3 of them one-shot.
- `packages/simulation`
  - GMP layer: demo users, lockout, session timeout, SHA-256 audit chain, batch lifecycle, EBR, PERFORMED / RELEASED signatures.
  - 5 scenarios and 24 virtual FAT scenarios with JSON/CSV evidence.
- `apps/web`: 11 pages (Overview, Line, Batch, Quality, Maintenance, I/O, Alarms, Audit trail, Settings, FAT, Architecture), log-in and signature dialogs, procedural 3D line.
- `plc/codesys`: 15 ST files: `DUT_Types`, `DUT_Alarm`, `GVL_IO`, `GVL_Config` (+ `GVL_Setpoints`), `GVL_HMI`, `GVL_Line`, eight function blocks, `PRG_Main`. Generated I/O, alarm and recipe CSV/JSON; example Modbus map.
- Tests: E2E suite rewritten for the new machine (7 HMI tests and operator test cases TC-01…TC-16); live-site suite adapted.
- Documents 01–12, README, runbook, interview guide and standards note rewritten.

### Revision 0.3.0 (2026-12-10): operator guidance and PLC online view

- **Operator page:** a plain-language state banner and a "What to do now" step list built from the controller state. The current step has the only action button. Also a station strip with pictograms and alarms in plain words. The guidance panel also sits in the Overview rail.
- **PLC online page:** a simulated online view in the style of an IEC 61131-3 IDE:
  - POU tree of the 15 ST files
  - ST editor with syntax colouring, live value boxes and the active CASE step
  - ladder view of seven output rungs, each citing its `PRG_Main.st` line
  - watch table

  Values are mapped from the simulation snapshot (`apps/web/src/plc/monitor.ts`); the ST is not executed. The page is labelled "not connected to a PLC" and `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.
- **E2E:** TC-17 to TC-21 added (`tests/e2e/operator-plc.spec.ts`), with screenshots 07, 08, 21, 22 and 23.

## Verification performed (actual commands, this machine)

| Command | Result |
|---|---|
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 problems |
| `npm test` | 94/94 passed (6 files) |
| `npm run fat:report` | 24/24 PASS, virtual only; evidence IDs identical to the previous run (re-run 2026-12-10) |
| `npm run build` | built; one JS chunk 1,431 kB (397 kB gzip) |
| `npm run test:e2e` | 28/28 passed (Microsoft Edge via Playwright `channel: msedge`, 5.1 min, 2026-12-10) |
| `npm run plc:export` | 72 I/O points, 22 alarms, 3 recipes written |
| `npm run test:live` | 33/33 passed against the deployed site (28 E2E + 5 deployment checks, commit eec0432, 2026-12-10) |
| ST compile | not run: no PLC compiler available on this machine (BLOCKED) |

## Defects found and fixed during verification

| Found by | Defect | Fix |
|---|---|---|
| E2E | TC-01 expected STOP to be accepted in STOPPED; the controller correctly refuses it there | Test now checks that STOP reached the controller and was not refused for access reasons |
| E2E review | The FAT summary assertion could match while the run was still in progress | Poll until all 24 results are in, then assert `24/24 PASS · 0 not passed` |
| Visual review | Header cells overflowed at 1600 px wide | Lower-priority cells hide below 1840 px; long badge text hides below 1560 px |
| Visual review | Quality chart and PackML diagram SVGs rendered oversized | Fixed viewBox and maximum widths; PackML diagram re-laid out |
| ST self-review | 2D array slice passed to a function block (not valid ST) | Copy the tare-out group into a local array first |
| ST self-review | Function-block output written from outside the block | Latched in a local variable in `PRG_Main` |
| ST self-review | Two global variable lists with the same name | Persistent setpoints moved to `GVL_Setpoints` |
| ST self-review | Array indexed by an enum (rejected with strict enums) | Index with `TO_INT(enum)` |
| ST review (0.3.0) | `PRG_Main.st` hold-nozzle latch was a no-op, so the per-scan pulse from `FB_CheckWeigher` was lost | `IF fbWeigh.axHoldNozzle[h] THEN axHoldNozzle[h] := TRUE; END_IF;` |
| Doc review | EBR and audit-trail exports did not say they were simulation output | Exports now carry scope `SIMULATION_DEMO_NOT_A_GMP_RECORD` |

## Known limitations

- ST not compiled; eight known TS/ST differences are listed in [`plc/README.md`](../plc/README.md).
- Ten alarms have no dedicated FAT scenario or unit test yet (see [04-ALARM-MATRIX.md](04-ALARM-MATRIX.md)).
- No heartbeat supervision for a future bridge.
- Rendering performance is not profiled; the web bundle is not code-split.
- Batch records and the audit trail exist only in memory and in exported files; a reload starts a fresh simulation (NFR-05).
- The GMP layer is a demonstration and is not validated.

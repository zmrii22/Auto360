# 06 · Factory acceptance test plan (virtual)

> **Scope: VIRTUAL SIMULATION ONLY.** These tests run the TypeScript controller against the simulated plant. They are not a FAT on real equipment and say nothing about the ST code on a PLC (`PLC_RUNTIME_VALIDATION=NOT_VERIFIED`).

## 1. Method

- Each scenario is code in [`packages/simulation/src/fat.ts`](../packages/simulation/src/fat.ts): a seed, a list of timed commands and plant faults, and assertions on the controller, plant and GMP state.
- A scenario is **PASS** only if every assertion passed. One failed assertion makes it **FAIL**; an exception makes it **ERROR**. A scenario that needs a tool that is not available is reported **BLOCKED**, never PASS.
- The evidence ID is `EV-<scenario>-<trace hash>`. The same code and seed give the same ID, so a rerun can be compared with the record.
- Run from the command line with `npm run fat:report` (writes `docs/evidence/fat/olf4_fat_report.json` and `olf4_fat_results.csv`), or from the FAT page in the HMI.

## 2. Acceptance criteria

All 24 scenarios PASS, every URS requirement in [01-SRS.md](01-SRS.md) covered by at least one PASS, and the report labelled virtual-only.

## 3. Scenarios and expected results

| ID | Title | Requirement | Expected |
|---|---|---|---|
| FAT-01 | Reset to IDLE | URS-01 PackML state model | STOPPED → RESETTING → IDLE within 1 s; machine homed; amber light while resetting |
| FAT-02 | Start needs an operator and a batch | URS-12 Access control · URS-14 Batch control | START denied without a session and without a batch; accepted with both; STOP works without a session |
| FAT-03 | Healthy start and rated output | URS-02 Throughput | STARTING 600 ms then EXECUTE; 160 bottles/min ±5 % at steady state; green light; no alarms |
| FAT-04 | Fill accuracy over 200 bottles | URS-03 Fill accuracy | Every net weight within tolerance; each nozzle mean within ±0.5 %; Cpk ≥ 1.33 per nozzle |
| FAT-05 | No bottle, no fill | URS-04 No-bottle-no-fill | A pump is never commanded for an empty slot; no product spilled |
| FAT-06 | Light bottle rejected at tare-in and not filled | URS-05 Tare check | Rejected TARE, never dosed, confirmed in the reject chute; weight statistics unaffected |
| FAT-07 | Nozzle drift corrected by weight control | URS-06 Closed-loop fill-weight control | At most 3 underfill rejects; nozzle 3 correction settles near +4 %; no hold; later fills in tolerance |
| FAT-08 | Missing and slanted caps rejected and verified | URS-07 Cap inspection · URS-08 Reject verification | CAP_TORQUE and CAP_VISION rejects, each confirmed by the reject chute sensor; neither reaches the outfeed |
| FAT-09 | Reject not verified aborts the line | URS-08 Reject verification | ALM-008 within the 800 ms window; ABORTED; outputs safe; RESET blocked until line clearance; recovery to EXECUTE |
| FAT-10 | Infeed starved: suspend and resume | URS-09 Upstream / downstream handling | SUSPENDED with ALM-014, no indexing while suspended; back to EXECUTE ~1 s after supply returns |
| FAT-11 | Outfeed full: suspend | URS-09 Upstream / downstream handling | Outfeed fills, SUSPENDED with ALM-015; resumes when cleared |
| FAT-12 | Cap chute empty: suspend before capping without caps | URS-09 Upstream / downstream handling | SUSPENDED with ALM-016 before the chute runs dry; no cap-missing rejects; resumes when refilled |
| FAT-13 | Product tank low and low-low | URS-09 Upstream / downstream handling | ALM-012 warning without stopping; ALM-013 suspends; inlet valve refills and the line resumes |
| FAT-14 | Guard door opened while running | URS-10 Abort on safety status | ALM-002 and ABORTING in the same scan; outputs safe; CLEAR refused while open; full recovery |
| FAT-15 | E-stop while running | URS-10 Abort on safety status | ALM-001, ABORTED, red light and horn; no automatic restart after release |
| FAT-16 | Index jam | URS-11 Motion supervision | ALM-004 after the 1.5 s move timeout; ABORTED; RESETTING completes the partial move; IDLE |
| FAT-17 | Batch completes and reconciles | URS-14 Batch control · URS-15 Reconciliation | COMPLETING then COMPLETE; good ≥ 100; loaded = good + rejected + cleared; controller counts equal plant counts |
| FAT-18 | Setpoint changes: role, reason, range, audit | URS-12 Access control · URS-13 Audit trail | Operator denied; short reason denied; valid change applied with old/new/reason audited; out-of-range raises ALM-020 |
| FAT-19 | Audit trail tamper detection | URS-13 Audit trail | Chain verifies; after the edit verification fails and names entry 3 |
| FAT-20 | Electronic signatures and release | URS-16 Electronic signatures | Order enforced; password re-entry required; release only by a different supervisor; signature bound to a record hash |
| FAT-21 | Seeded replay reproduces the run | URS-17 Deterministic simulation | Identical logical hash and counters; no password in the trace |
| FAT-22 | Hold, bottle down and unhold | URS-01 PackML state model | HOLDING finishes the cycle then HELD; UNHOLD returns to EXECUTE; ALM-018 holds; UNHOLD refused until cleared and acknowledged |
| FAT-23 | Four consecutive rejects hold the line | URS-06 Closed-loop fill-weight control | Nozzle 3 rejected 4 times in a row; ALM-010 HOLD; HELD |
| FAT-24 | Maintenance mode and jogs | URS-18 Maintenance functions | Jogs need Supervisor and MAINTENANCE; each jog completes; START refused in MAINTENANCE |

## 4. Results

Executed 2026-12-08T08:26:15.034Z · build `autoline360-olf4@0.1.0 local` · **24/24 PASS**, 0 FAIL, 0 ERROR.

| ID | Status | Assertions | Final state | Seed | Sim time | Evidence ID |
|---|---|---|---|---|---|---|
| FAT-01 | PASS | 6/6 | IDLE | 101 | 0.5 s | `EV-FAT-01-74728cf4` |
| FAT-02 | PASS | 6/6 | STOPPED | 202 | 4.6 s | `EV-FAT-02-94555b0a` |
| FAT-03 | PASS | 6/6 | EXECUTE | 303 | 46.1 s | `EV-FAT-03-90390bff` |
| FAT-04 | PASS | 11/11 | COMPLETE | 404 | 87.6 s | `EV-FAT-04-443a12a3` |
| FAT-05 | PASS | 5/5 | COMPLETE | 505 | 26.1 s | `EV-FAT-05-5548fe53` |
| FAT-06 | PASS | 6/6 | EXECUTE | 606 | 17.2 s | `EV-FAT-06-20fa998f` |
| FAT-07 | PASS | 5/5 | EXECUTE | 707 | 81.1 s | `EV-FAT-07-289d9de5` |
| FAT-08 | PASS | 5/5 | EXECUTE | 808 | 20.2 s | `EV-FAT-08-5555510b` |
| FAT-09 | PASS | 11/11 | EXECUTE | 909 | 25.1 s | `EV-FAT-09-9466507a` |
| FAT-10 | PASS | 6/6 | EXECUTE | 1010 | 29.6 s | `EV-FAT-10-61ecfda3` |
| FAT-11 | PASS | 4/4 | EXECUTE | 1111 | 26.7 s | `EV-FAT-11-84e70858` |
| FAT-12 | PASS | 4/4 | EXECUTE | 1212 | 21.6 s | `EV-FAT-12-9d1d14fb` |
| FAT-13 | PASS | 6/6 | EXECUTE | 1313 | 27.3 s | `EV-FAT-13-c0fa9d53` |
| FAT-14 | PASS | 6/6 | EXECUTE | 1414 | 10.2 s | `EV-FAT-14-731d9b5c` |
| FAT-15 | PASS | 5/5 | EXECUTE | 1515 | 14.1 s | `EV-FAT-15-5bdddc16` |
| FAT-16 | PASS | 5/5 | IDLE | 1616 | 10.0 s | `EV-FAT-16-c8508c60` |
| FAT-17 | PASS | 8/8 | COMPLETE | 1717 | 68.1 s | `EV-FAT-17-0e37421c` |
| FAT-18 | PASS | 7/7 | EXECUTE | 1818 | 1.1 s | `EV-FAT-18-54b15d3f` |
| FAT-19 | PASS | 4/4 | STOPPED | 1919 | 6.2 s | `EV-FAT-19-45afb93c` |
| FAT-20 | PASS | 9/9 | COMPLETE | 2020 | 34.3 s | `EV-FAT-20-62308017` |
| FAT-21 | PASS | 4/4 | ABORTED | 2121 | 35.3 s | `EV-FAT-21-7e7ae23d` |
| FAT-22 | PASS | 8/8 | EXECUTE | 2222 | 9.9 s | `EV-FAT-22-2bf07d5c` |
| FAT-23 | PASS | 4/4 | HELD | 2323 | 19.1 s | `EV-FAT-23-8b2aed14` |
| FAT-24 | PASS | 11/11 | IDLE | 2424 | 3.9 s | `EV-FAT-24-f6f234bd` |

The full assertion list with measured values is in the JSON report.

## 5. Requirement coverage

| Requirement | Scenarios |
|---|---|
| URS-01 | FAT-01, FAT-22 |
| URS-02 | FAT-03 |
| URS-03 | FAT-04 |
| URS-04 | FAT-05 |
| URS-05 | FAT-06 |
| URS-06 | FAT-07, FAT-23 |
| URS-07 | FAT-08 |
| URS-08 | FAT-08, FAT-09 |
| URS-09 | FAT-10, FAT-11, FAT-12, FAT-13 |
| URS-10 | FAT-14, FAT-15 |
| URS-11 | FAT-16 |
| URS-12 | FAT-02, FAT-18 |
| URS-13 | FAT-18, FAT-19 |
| URS-14 | FAT-02, FAT-17 |
| URS-15 | FAT-17 |
| URS-16 | FAT-20 |
| URS-17 | FAT-21 |
| URS-18 | FAT-24 |

## 6. Not covered by this FAT

- The ST package on a PLC runtime (see [12-PLC-VALIDATION-STATUS.md](12-PLC-VALIDATION-STATUS.md)).
- Real I/O, drives, load cells, vision and their timing.
- Safety functions (out of scope; see [08-RISK-AND-SAFETY-LIMITS.md](08-RISK-AND-SAFETY-LIMITS.md)).
- Computerised-system validation of the GMP layer (IQ/OQ/PQ).
- Alarms with no scenario yet; see [04-ALARM-MATRIX.md](04-ALARM-MATRIX.md).

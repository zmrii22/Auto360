# 01 · Software Requirements Specification

**Product:** AutoLine 360, a simulated conveyor sorting cell with a virtual controller and an operator HMI.
**Scope:** Mode A (browser simulation). Mode B (real PLC integration) is out of scope and not built.
**Status of real-PLC validation:** `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.

## 1. Purpose and boundary

AutoLine 360 shows the controls-engineering work behind a small sorting cell:
- a deterministic scan-based controller
- product tracking
- alarm handling
- a high-performance HMI
- a virtual FAT

The machine, its sensors and its actuators are **simulated**. The software controls no equipment, scans no network and exposes no control endpoint.

```
 feeder ─► [PE entry] ─► [PE classify + class A/B bits] ─► Diverter A ─► Diverter B ─► [PE reject] ─► reject bin
                                                              │              │
                                                           lane A          lane B
                                                         [PE exit A]     [PE exit B]
                                                            bin A           bin B
 VFD-driven belt (encoder 1000 pulses/m) · pneumatic pushers with home/extended feedback · guard + E-stop status feedback
```

## 2. Functional requirements and how each is verified

Verification: **U** = Vitest unit test, **F** = virtual FAT scenario (`packages/simulation/src/fat.ts`), **E** = Playwright E2E in a real browser, **R** = review or inspection.

| ID | Pri | Requirement (abridged) | Implemented in | Verified by |
|---|---|---|---|---|
| FR-001 | Must | AUTO/MANUAL switch only when permitted (IDLE, no motion) | `controller.ts` `applyCommand` | U, F-17 |
| FR-002 | Must | START edge-triggered, only from IDLE with permissives | `sequence()`, `RTrig` | U, F-01, F-14, E |
| FR-003 | Must | STOP ends feeding, controlled stop to IDLE | `sequence()` STOPPING | U, F-02, E |
| FR-004 | Must | Fault de-energises motion and latches | trip in `scan()`, `writeOutputs()` | U, F-07, F-08, F-10, E |
| FR-005 | Must | Reset only after cause cleared and acknowledged, never starts | `resetBlockers()`, `rStart.reset(true)` | U, F-10, F-15, E |
| FR-006 | Must | One tracking slot per entry rising edge | `ProductTracker` | U, F-06 |
| FR-007 | Must | Class A/B/Unknown sets destination | `ProductTracker.assign` | U, F-03, F-04, F-05 |
| FR-008 | Must | Encoder position decides diverter firing | `ProductTracker` step 4 | U, F-03, F-04 |
| FR-009 | Must | Good count only on exit-sensor confirmation | `confirmLane`, `ExitDebounce` | U, F-03, F-04, F-06 |
| FR-010 | Must | Invalid class goes to REJECT and is counted | tracker + reject window | U, F-05 |
| FR-011 | Must | Every I/O point exposed by consistent names | `IO_DICTIONARY`, I/O page, 3D drawer | U (contracts), E |
| FR-012 | Must | Overview, Auto, Manual, I/O, Alarms, Production (trends), FAT tabs | `apps/web/src/pages/*` | E (all 9 screens) |
| FR-013 | Must | Alarms carry timestamp, source, cause, reset condition, history | `ALARMS`, Alarms page | U, R |
| FR-014 | Must | Drive fault, jam, stuck PE, low air, full lane, comm timeout injectable | `Plant.inject`, test panel | F-07…F-13, E |
| FR-015 | Must | HMI and 3D from one controller snapshot | `SimRuntime.latest()` / UI store | R (single `Simulation` instance) |
| FR-016 | Must | Save trace and replay with same seed | `exportTrace`, `Simulation.replay` | U, F-16 |
| FR-017 | Must | Nothing actuates real equipment | no I/O drivers, no network code | R |
| FR-018 | Must | ST ↔ TS cross-reference documented | `plc/README.md`, Architecture page | R |
| FR-019 | Must | FAT runner records scenario, expected, actual, pass/fail | `FatRunner.tsx`, `fat-report.ts` | F, E |
| FR-020 | Must | Static deploy, no credentials | Vite static build, Pages workflow | build |
| FR-021 | Should | VFD accel/decel ramps | `Plant` drive model (0.6 / 0.9 m/s²) | U |
| FR-022 | Should | Target, feed interval, speed range configurable | `setParam`, Configuration page | U, F-18 |
| FR-023 | Should | Manual jog time-bounded and permissive-gated | `JOG_*` commands, `manualDenied()` | U, F-17 |
| FR-024 | Should | Keyboard, non-colour alarm cues, reduced motion | shapes + text on every status, F2–F5, prefs | R, E |
| FR-025 | Could | Modbus gateway to a real SoftPLC | **not built**; example map only | — |
| FR-026 | Could | TS vs compiled-ST trace comparison | **not built** (no PLC runtime available) | BLOCKED |
| FR-027 | Could | Servo demonstrator | **not built** | — |

## 3. Non-functional requirements

| ID | Target | How it is met |
|---|---|---|
| NFR-001 | Same seed + commands give identical logical output | mulberry32 RNG, fixed tick, FNV-1a hash over STATE/ALARM/COUNT/TRACK events; F-16 |
| NFR-002 | Fixed 20–50 ms tick, independent of frame rate | 20 ms tick, frame accumulator; time scale changes ticks per frame, not tick length |
| NFR-003 | 45–60 FPS | Instanced product pool (48), shared materials, DPR capped at 1.75. Not formally profiled |
| NFR-004 | Commands visible within one snapshot cycle | UI store republished on every command and every 80 ms |
| NFR-005 | Never claim a real machine kept running | Reload starts a fresh simulation; header always says SIMULATED |
| NFR-006 | No hardware path; SIMULATED watermark | No drivers; permanent header badge |
| NFR-007 | No admin, Docker, drivers or services | Node user install + npm only |
| NFR-008 | Unit tests for transitions, tracking, alarms, counts, replay | 94 Vitest tests |
| NFR-009 | Each alarm has action and preconditions | `ALARMS` catalogue fields `operatorAction`, `resetCondition`, `recoverySteps` |
| NFR-010 | Logic independent of renderer and HMI | `packages/*` have no React or Three imports |
| NFR-011 | Bridge loopback-only and disabled | No bridge built; Vite servers bind 127.0.0.1 |
| NFR-012 | Build, lint, typecheck, tests in CI | `.github/workflows/ci.yml` |

## 4. Assumptions and limits

- Geometry, timings and sensor behaviour are plausible values for a demonstration cell, not measurements of a real machine.
- The E-stop and guard signals model *status feedback* from a separate safety system. Nothing here is safety-rated.
- Mode B, the optional bridge and the servo demonstrator are not implemented.

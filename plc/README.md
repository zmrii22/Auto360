# AutoLine 360 · OLF-4: IEC 61131-3 Structured Text package

> **Status: `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.**
> These sources have **not** been compiled or run in CODESYS, TwinCAT 3, OpenPLC or any other PLC tool. No PLC compiler or runtime was available on the build machine, and none was installed (no admin rights). Nothing here has been connected to hardware.
> This is educational logic for a simulated oral liquid filling and capping line. It is **not a safety program** and not a validated GMP system. Do not connect it to real equipment.

## What is here

| Path | Content |
|---|---|
| `codesys/DUT_Types.st` | `E_PackMLState` (PackML state numbers), `E_MachineMode`, `E_CycleStep`, `E_StationPhase`, `E_RejectReason`, `E_JogKind`, `ST_BottleRecord`, `ST_Nozzle`, `ST_Recipe`, `ST_Pending`, `ST_Counters` |
| `codesys/DUT_Alarm.st` | `E_AlarmCode` (ALM-001…022), `E_AlarmSeverity`, `E_AlarmAction`, `ST_AlarmDef`, `ST_AlarmInstance` |
| `codesys/GVL_IO.st` | Logical I/O image, tag names identical to the TypeScript contract. `AT %I*` / `%Q*` placeholders, no physical addresses |
| `codesys/GVL_Config.st` | Timers and control constants; second object `GVL_Setpoints` (persistent accepted setpoints) |
| `codesys/GVL_HMI.st` | HMI/SCADA command pulses, setpoint and batch requests, status |
| `codesys/GVL_Line.st` | Shift register `astReg[0..6, 1..4]` |
| `codesys/FB_AlarmManager.st` | ISA-18.2-style raise / acknowledge / latch / reset by action group |
| `codesys/FB_PackMLState.st` | PackML base state model: commands, alarm reactions, acting-state completion |
| `codesys/FB_IndexServo.st` | Index start and in-position supervision (ALM-004) |
| `codesys/FB_FillStation.st` | Dive, dose, rise; no-bottle-no-fill; beam and dose timeouts |
| `codesys/FB_CapStation.st` | Lower, spin, torque sample, rise |
| `codesys/FB_CheckWeigher.st` | Net weight, tolerance check, per-nozzle statistics and weight control |
| `codesys/FB_ShiftRegister.st` | Register shift on index, load from presence sensors, clear |
| `codesys/FB_RejectVerify.st` | Reject-chute and outfeed confirmation windows (ALM-008, ALM-009) |
| `codesys/PRG_Main.st` | Fixed scan order wiring every block |
| `io_dictionary.csv`, `io_dictionary.json`, `alarm_matrix.csv`, `recipes.csv` | Generated from `packages/contracts` by `npm run plc:export` |
| `modbus-map.example.json` | Example map for an optional bridge, generated from the I/O dictionary. Disabled, loopback only, not tested |
| `openplc/README.md`, `twincat/README.md` | Porting notes for those targets |

## Where the behaviour is actually verified

The same logic exists in TypeScript (`packages/controller`) and runs in the browser simulator. **That** version is covered by unit tests and the 24 virtual FAT scenarios (`npm test`, `npm run fat:report`). The ST files are a hand translation of it:

| ST | TypeScript (`packages/controller/src`) |
|---|---|
| `PRG_Main` | `VirtualController.scan()`, `applyCommand()`, `startBlocker()` |
| `FB_PackMLState` | `applyCommand()` (state part), `react()`, `runStateMachine()` |
| `FB_IndexServo` | cycle step `INDEX`, jog `INDEX` |
| `FB_FillStation` | `runFill()` |
| `FB_CapStation` | `runCap()` |
| `FB_CheckWeigher` | tare-out part of `startWork()`, `weightControl()` |
| `FB_ShiftRegister` | `shiftRegister()` |
| `FB_RejectVerify` | `runConfirmations()`, `pendingReject`, `pendingOutfeed` |
| `FB_AlarmManager` | `AlarmManager` (`alarm-manager.ts`) |
| `GVL_Config` | `CONTROL_PARAMS`, `SETPOINTS` (`packages/contracts/src/config.ts`) |

Passing TypeScript tests say nothing about whether the ST compiles or behaves the same on a PLC.

## What stays outside the PLC

Login, roles, the SHA-256 audit trail, electronic signatures, the batch record, reconciliation and OEE belong to the SCADA/MES layer (`packages/simulation/src/gmp.ts`), as on a real line. The PLC receives only `GVL_HMI.xSessionActive` and the approved batch (`xCmdLoadBatch`, `stRecipeReq`, `udiTargetReq`). The recipe is master data: the HMI cannot edit it.

## Known differences between the ST and the TS model

Found while translating. They must be resolved or accepted during real validation:

1. **Event alarm latency.** TS calls `react()` again after the stations, so an alarm raised by a station (ALM-004, 006, 007, 008, 009, 010, 011, 021) changes the state in the same scan. In ST the event reaches `FB_AlarmManager` and `FB_PackMLState` at the start of the next scan (20 ms later). Outputs still go to the safe image in the same scan through `xAbortLatched`.
2. **Time base.** ST accumulates `GVL_Config.tScanCycle` (20 ms) per scan. A real task with jitter needs a measured cycle time or `TON` instances.
3. **Pending-bottle freeze at abort.** TS freezes every pending confirm window at abort. ST freezes the oldest entry of each list; the rest are dropped at line clearance anyway.
4. **FIFO size.** ST pending lists are rings of 16 and raise the matching alarm on overflow. TS has no fixed limit.
5. **OEE and counters per batch.** TS keeps OEE time accounting in the controller. ST leaves OEE to the SCADA/MES layer.
6. **Batch load checks.** TS `CREATE_BATCH` checks state and an empty machine in the GMP layer before loading. ST trusts the SCADA layer to do the same before pulsing `xCmdLoadBatch`.
7. **Bridge watchdog.** Neither model has a communications watchdog yet. Any future bridge must drop `xSessionActive` on a stale heartbeat (see `modbus-map.example.json`).
8. **Diagnostics text.** TS produces human-readable alarm details and trace events. ST exposes codes and a short `sCmdReason` only.

## Target environment note

Written in **CODESYS V3.5 dialect**: `{attribute 'qualified_only'}`, `{attribute 'strict'}`, `AT %I*` placeholders, array initialisers with structure literals, `MEMSET`/`ADR`/`SIZEOF` (CAA MemoryUtils), `TIME_TO_UDINT` / `REAL_TO_TIME`. Standard library blocks used: `R_TRIG`. TwinCAT 3 accepts most of this. OpenPLC needs changes (see `openplc/README.md`). Portability is **not** claimed.

## Compile checklist (to change the status, every row needs evidence)

| # | Check | Status |
|---|---|---|
| 1 | Create a CODESYS V3.5 standard project (CODESYS Control Win V3 soft PLC); record exact version | NOT RUN |
| 2 | Import DUTs first (split `DUT_Types.st` and `DUT_Alarm.st` into one object per type), then GVLs (split `GVL_Config.st` into `GVL_Config` and `GVL_Setpoints`), then FBs, then `PRG_Main` | NOT RUN |
| 3 | Build: zero errors. Record all warnings | NOT RUN |
| 4 | Check strict-enum assignments, `TO_USINT(i)` into `E_AlarmCode` in `FB_AlarmManager`, and `TO_INT(enum)` array indexing in `PRG_Main` | NOT RUN |
| 5 | Check the `ARRAY OF ST_AlarmDef` initialiser in `FB_AlarmManager` | NOT RUN |
| 6 | Configure a cyclic task at 20 ms calling `PRG_Main`; confirm `tScanCycle` matches | NOT RUN |
| 7 | Simulation mode (no I/O mapped): force inputs and run FAT-01…FAT-24 by hand or with a test harness; record traces | NOT RUN |
| 8 | Compare state sequences and counts against `docs/evidence/fat/olf4_fat_report.json` | NOT RUN |
| 9 | Peer review by a qualified controls engineer | NOT RUN |

The status record lives in [`docs/12-PLC-VALIDATION-STATUS.md`](../docs/12-PLC-VALIDATION-STATUS.md).

## Hard limits

- No electrical wiring, terminal assignment, voltage, fusing or safety category is specified anywhere in this package.
- E-stop and guard tags are **status feedback** from a separate, rated safety system. Safety functions must never depend on this program.
- The optional Modbus bridge is not implemented. The example map is disabled, bound to `127.0.0.1`, and has no network scanning.

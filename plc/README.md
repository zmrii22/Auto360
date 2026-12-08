# AutoLine 360: IEC 61131-3 Structured Text package

> **Status: `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`.**
> These sources have **not** been compiled or run in CODESYS, TwinCAT 3, OpenPLC or any other PLC tool. No PLC compiler or runtime was available on the build machine, and none was installed (no admin rights). Nothing here has been connected to hardware.
> This is educational logic for a simulated machine. It is **not a safety program**. Do not connect it to real equipment.

## What is here

| Path | Content |
|---|---|
| `codesys/DUT_MachineState.st` | `E_MachineState`, `E_MachineMode` |
| `codesys/DUT_AlarmCode.st` | `E_AlarmCode` (ALM-001…014), `E_AlarmSeverity`, `ST_AlarmDef`, `ST_AlarmInstance` |
| `codesys/DUT_ProductType.st` | `E_ProductClass`, `E_Destination`, `E_SlotPhase`, `ST_TrackSlot` |
| `codesys/GVL_IO.st` | Logical I/O image with `AT %I*` / `%Q*` placeholders (no physical addresses) |
| `codesys/GVL_HMI.st` | HMI command pulses, parameter requests, status tags (spec §8.1) |
| `codesys/GVL_Config.st` | Timing, geometry and limit constants; persistent accepted settings |
| `codesys/FB_MachineSequence.st` | IDLE / PRECHECK / RUNNING / STOPPING / FAULT lifecycle |
| `codesys/FB_ConveyorDrive.st` | Run command, speed reference, manual jog, stall supervision |
| `codesys/FB_ProductTracker.st` | Encoder FIFO, classification, diverter decisions, exit confirmation, supervision |
| `codesys/FB_Diverter.st` | `E_DiverterStep` + extend/hold/retract with feedback timeout |
| `codesys/FB_AlarmManager.st` | ISA-18.2-style raise / acknowledge / latch / reset |
| `codesys/FB_Counter.st` | Exit-sensor edge de-duplication (lock-out) |
| `codesys/PRG_Main.st` | Deterministic scan order wiring all blocks |
| `io_dictionary.csv`, `io_dictionary.json` | Generated from `packages/contracts` by `npm run plc:export` |
| `alarm_matrix.csv` | Generated alarm matrix |
| `modbus-map.example.json` | Example map for an optional bridge. Disabled, loopback only, not tested |
| `openplc/README.md`, `twincat/README.md` | Porting notes for those targets |

## Where the behaviour is actually verified

The same logic exists in TypeScript (`packages/controller`) and runs in the browser simulator. **That** version is covered by unit tests and the 18 virtual FAT scenarios (`npm test`, `npm run fat:report`). The ST files are a hand translation of it, block by block:

| ST | TypeScript |
|---|---|
| `PRG_Main` | `VirtualController.scan()` |
| `FB_MachineSequence` | `VirtualController.sequence()` |
| `FB_ConveyorDrive` | `VirtualController.writeOutputs()` + stall TON in `scan()` |
| `FB_ProductTracker` | `ProductTracker` (`tracker.ts`) |
| `FB_Counter` | `ExitDebounce` (`tracker.ts`) |
| `FB_Diverter` | `Diverter` (`diverter.ts`) |
| `FB_AlarmManager` | `AlarmManager` (`alarm-manager.ts`) |
| `GVL_Config` | `CONTROL_PARAMS`, `LIMITS`, `LAYOUT` |

Passing TypeScript tests say nothing about whether the ST compiles or behaves the same on a PLC.

## Known differences between the ST and the TS model

Found while translating. They must be resolved or accepted during real validation:

1. **Stall detection latency.** TS evaluates the stall TON before tracking, using last scan's outputs. In `PRG_Main` the drive block runs after the sequence, so the ALM-005 stall event reaches the alarm manager one scan (20 ms) later.
2. **Time base.** ST accumulates `GVL_Config.tScanCycle` (20 ms) per scan. A real task with jitter needs a measured cycle time, or `TON` instances for every duration.
3. **Settings apply.** TS validates each parameter command separately. ST applies all settings atomically on `HMI_ApplySettings` and rejects the whole set if any value is out of range.
4. **Counter reset.** TS allows counter reset in IDLE or FAULT. ST allows it in IDLE only.
5. **FIFO overflow.** The ST FIFO holds 32 slots and silently ignores entries beyond that. TS has no fixed limit. A real implementation must raise an alarm on overflow.
6. **Diagnostics text.** TS produces human-readable alarm details and trace events. ST exposes codes and counters only. Event logging is platform-specific.

## Target environment note

Written in **CODESYS V3.5 dialect**: `{attribute 'qualified_only'}`, `{attribute 'strict'}`, `AT %I*` placeholders, array initialisers with structure literals, `TIME_TO_UDINT` / `REAL_TO_TIME` conversions. Standard library blocks used: `R_TRIG`, `TON` (IEC standard library). TwinCAT 3 accepts most of this. OpenPLC needs changes (see `openplc/README.md`). Portability is **not** claimed.

## Compile checklist (to change the status, every row needs evidence)

| # | Check | Status |
|---|---|---|
| 1 | Create a CODESYS V3.5 standard project; record exact version and target device | NOT RUN |
| 2 | Import DUTs first, then GVLs, then FBs, then `PRG_Main`. `FB_Diverter.st` contains two objects (`E_DiverterStep` type and the FB), so split them on import | NOT RUN |
| 3 | Build: zero errors. Record all warnings | NOT RUN |
| 4 | Check strict-enum assignments (`E_DiverterStep`, `E_MachineState`) and the `eFirstTrip := TO_USINT(i)` implicit enum conversion in `FB_AlarmManager` | NOT RUN |
| 5 | Check the `ARRAY OF ST_AlarmDef` initialiser syntax in `FB_AlarmManager` | NOT RUN |
| 6 | Configure a cyclic task at 20 ms calling `PRG_Main`; confirm `tScanCycle` matches | NOT RUN |
| 7 | Simulation mode (no I/O mapped): force inputs and run FAT-01…FAT-18 by hand or with a test harness; record traces | NOT RUN |
| 8 | Compare state sequences and counts against `docs/evidence/fat/autoline360_fat_report.json` | NOT RUN |
| 9 | Peer review by a qualified controls engineer | NOT RUN |

The status record lives in [`docs/12-PLC-VALIDATION-STATUS.md`](../docs/12-PLC-VALIDATION-STATUS.md).

## Hard limits

- No electrical wiring, terminal assignment, voltage, fusing or safety category is specified anywhere in this package.
- E-stop and guard tags are **status feedback** from a separate, rated safety system. Safety functions must never depend on this program.
- The optional Modbus bridge is not implemented. The example map is disabled, bound to `127.0.0.1`, and has no network scanning.

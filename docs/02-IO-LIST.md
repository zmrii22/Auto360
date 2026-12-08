# 02 · I/O list

**Source of truth:** `packages/contracts/src/io.ts`. The CSV and JSON in `plc/` are generated from it (`npm run plc:export`), so the three cannot drift.
All points are **logical tags** for the simulated cell. `hardware_validated = NO` for every row.

| Class | Count | Examples |
|---|---|---|
| DI | 21 | `DI_EStopHealthy`, `DI_PE_Entry`, `DI_ClassA`, `DI_DivA_Home`, `DI_LaneA_Full` |
| AI | 2 | `AI_ActualSpeed` (m/s), `AI_EncoderPulses` (1000 /m) |
| DO | 8 | `DO_ConveyorRun`, `DO_FeederEnable`, `DO_DivA_Extend`, lamps, buzzer |
| AO | 1 | `AO_SpeedRef` (m/s) |

The full table, with meaning, IEC type, default and simulated source, is in [`plc/io_dictionary.csv`](../plc/io_dictionary.csv). The I/O Diagnostics screen shows it live with filter, sort, last-change time and active forced faults, and can export it as CSV.

## Conceptual signal interface (not a wiring diagram)

```
  Safety system (separate, rated) ──status──► DI_EStopHealthy, DI_GuardHealthy
  VFD ─────────────── status ────────────────► DI_DriveReady, DI_DriveFault, AI_ActualSpeed
      ◄────────────── command ─────────────── DO_ConveyorRun, AO_SpeedRef
  Belt encoder ──────────────────────────────► AI_EncoderPulses
  Photoeyes (entry, classify, exit A/B, reject) ► DI_PE_*
  Class sensor ──────────────────────────────► DI_ClassA, DI_ClassB
  Diverter valves ◄─────────────────────────── DO_DivA_Extend, DO_DivB_Extend
  Diverter reed switches ────────────────────► DI_DivA_Home/Extended, DI_DivB_Home/Extended
  Bin level switches ────────────────────────► DI_LaneA_Full, DI_LaneB_Full
  Stack light / buzzer ◄───────────────────── DO_LampGreen/Amber/Red, DO_Buzzer
```

This shows **information flow only**. It deliberately says nothing about terminals, voltages, sinking/sourcing, fusing, cable types, safety categories or device selection. Those are electrical design decisions for a qualified engineer and are outside this project.

## HMI tags

Command and status tags (`HMI_StartPulse`, `HMI_ResetPulse`, `HMI_SpeedSetpoint`, …) are listed in [`plc/codesys/GVL_HMI.st`](../plc/codesys/GVL_HMI.st). Pulses last one scan, so a held button cannot repeat a command (FAT-14).

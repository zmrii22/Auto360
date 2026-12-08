# 02 · I/O list

Logical signals of the simulated OLF-4 line. The single source is [`packages/contracts/src/io.ts`](../packages/contracts/src/io.ts); [`plc/io_dictionary.json`](../plc/io_dictionary.json) and [`plc/io_dictionary.csv`](../plc/io_dictionary.csv) are generated from it with `npm run plc:export`, and [`plc/codesys/GVL_IO.st`](../plc/codesys/GVL_IO.st) uses the same tag names.

**Status: logical tags only, not hardware validated.** No terminal numbers, voltages, cable types or wiring are given. Those belong to an electrical design by a qualified engineer.

| Class | Count |
|---|---|
| DI | 36 |
| AI | 13 |
| DO | 19 |
| AO | 4 |
| **Total** | **72** |

## Digital inputs

| Tag | Type | Meaning | Default | Simulated source |
|---|---|---|---|---|
| `DI_StartPB` | BOOL | Start pushbutton | False | Operator panel (simulated) |
| `DI_StopPB` | BOOL | Stop pushbutton | False | Operator panel (simulated) |
| `DI_ResetPB` | BOOL | Reset pushbutton | False | Operator panel (simulated) |
| `DI_EStopHealthy` | BOOL | E-stop status feedback from separate safety system (not safety-rated here) | True | E-stop model |
| `DI_DoorsClosed` | BOOL | All guard doors closed (status feedback from safety system) | True | Guard door model |
| `DI_AirHealthy` | BOOL | Compressed air above threshold | True | Pneumatic supply model |
| `DI_IndexServoReady` | BOOL | Index servo drive ready | True | Index servo model |
| `DI_IndexServoFault` | BOOL | Index servo drive fault | False | Index servo model |
| `DI_IndexInPosition` | BOOL | Index axis in position (move complete) | True | Index servo model |
| `DI_NozzleBeamUp` | BOOL | Filling nozzle beam at top | True | Nozzle beam model |
| `DI_NozzleBeamDown` | BOOL | Filling nozzle beam at dive depth | False | Nozzle beam model |
| `DI_PumpReady` | BOOL | All servo piston pumps ready | True | Pump drive model |
| `DI_PumpBusy_1` | BOOL | Pump 1 dosing in progress | False | Pump 1 model |
| `DI_PumpBusy_2` | BOOL | Pump 2 dosing in progress | False | Pump 2 model |
| `DI_PumpBusy_3` | BOOL | Pump 3 dosing in progress | False | Pump 3 model |
| `DI_PumpBusy_4` | BOOL | Pump 4 dosing in progress | False | Pump 4 model |
| `DI_CapperUp` | BOOL | Capping head at top | True | Capper model |
| `DI_CapperDown` | BOOL | Capping head down on bottles | False | Capper model |
| `DI_CapChuteOK` | BOOL | Cap chute above minimum level | True | Cap feeder model |
| `DI_InfeedBottlesOK` | BOOL | Infeed accumulation has enough bottles for an index | True | Infeed model |
| `DI_BottlePresent_1` | BOOL | Bottle present at infeed slot 1 | False | Infeed sensors |
| `DI_BottlePresent_2` | BOOL | Bottle present at infeed slot 2 | False | Infeed sensors |
| `DI_BottlePresent_3` | BOOL | Bottle present at infeed slot 3 | False | Infeed sensors |
| `DI_BottlePresent_4` | BOOL | Bottle present at infeed slot 4 | False | Infeed sensors |
| `DI_BottleDown` | BOOL | Toppled bottle detected at infeed | False | Infeed topple sensor |
| `DI_TankLow` | BOOL | Product buffer tank below low level (20 %) | False | Tank level switch |
| `DI_TankLowLow` | BOOL | Product buffer tank below low-low level (5 %) | False | Tank level switch |
| `DI_VisionReady` | BOOL | Vision system ready | True | Vision model |
| `DI_VisCapOK_1` | BOOL | Vision: cap present and straight on slot 1 | False | Vision model |
| `DI_VisCapOK_2` | BOOL | Vision: cap present and straight on slot 2 | False | Vision model |
| `DI_VisCapOK_3` | BOOL | Vision: cap present and straight on slot 3 | False | Vision model |
| `DI_VisCapOK_4` | BOOL | Vision: cap present and straight on slot 4 | False | Vision model |
| `DI_RejectPushersHome` | BOOL | All reject pushers retracted | True | Reject pusher model |
| `DI_RejectConfirm` | BOOL | Reject chute photoeye (one pulse per rejected bottle) | False | Reject chute model |
| `DI_OutfeedCount` | BOOL | Outfeed photoeye (one pulse per good bottle) | False | Outfeed model |
| `DI_OutfeedFull` | BOOL | Outfeed table full / blocked | False | Outfeed model |

## Analog inputs

| Tag | Type | Meaning | Default | Simulated source |
|---|---|---|---|---|
| `AI_TareIn_1` | REAL | Tare-in load cell 1 (empty bottle) | 0 | Load cell TI1 model |
| `AI_TareIn_2` | REAL | Tare-in load cell 2 (empty bottle) | 0 | Load cell TI2 model |
| `AI_TareIn_3` | REAL | Tare-in load cell 3 (empty bottle) | 0 | Load cell TI3 model |
| `AI_TareIn_4` | REAL | Tare-in load cell 4 (empty bottle) | 0 | Load cell TI4 model |
| `AI_Gross_1` | REAL | Tare-out load cell 1 (filled, capped bottle) | 0 | Load cell TO1 model |
| `AI_Gross_2` | REAL | Tare-out load cell 2 (filled, capped bottle) | 0 | Load cell TO2 model |
| `AI_Gross_3` | REAL | Tare-out load cell 3 (filled, capped bottle) | 0 | Load cell TO3 model |
| `AI_Gross_4` | REAL | Tare-out load cell 4 (filled, capped bottle) | 0 | Load cell TO4 model |
| `AI_CapTorque_1` | REAL | Capping spindle 1 final torque | 0 | Spindle 1 model |
| `AI_CapTorque_2` | REAL | Capping spindle 2 final torque | 0 | Spindle 2 model |
| `AI_CapTorque_3` | REAL | Capping spindle 3 final torque | 0 | Spindle 3 model |
| `AI_CapTorque_4` | REAL | Capping spindle 4 final torque | 0 | Spindle 4 model |
| `AI_TankLevel` | REAL | Product buffer tank level | 75 | Tank model |

## Digital outputs

| Tag | Type | Meaning | Default | Simulated source |
|---|---|---|---|---|
| `DO_IndexStart` | BOOL | Index servo: start one index move | False | Virtual controller |
| `DO_NozzleDive` | BOOL | Nozzle beam: dive into bottles | False | Virtual controller |
| `DO_PumpDose_1` | BOOL | Pump 1: start dose | False | Virtual controller |
| `DO_PumpDose_2` | BOOL | Pump 2: start dose | False | Virtual controller |
| `DO_PumpDose_3` | BOOL | Pump 3: start dose | False | Virtual controller |
| `DO_PumpDose_4` | BOOL | Pump 4: start dose | False | Virtual controller |
| `DO_CapperDown` | BOOL | Capping head: lower onto bottles | False | Virtual controller |
| `DO_CapperSpin` | BOOL | Capping spindles: tighten | False | Virtual controller |
| `DO_RejectPush_1` | BOOL | Reject pusher 1: extend | False | Virtual controller |
| `DO_RejectPush_2` | BOOL | Reject pusher 2: extend | False | Virtual controller |
| `DO_RejectPush_3` | BOOL | Reject pusher 3: extend | False | Virtual controller |
| `DO_RejectPush_4` | BOOL | Reject pusher 4: extend | False | Virtual controller |
| `DO_InfeedEnable` | BOOL | Infeed: release bottles into the machine | False | Virtual controller |
| `DO_OutfeedRun` | BOOL | Outfeed table conveyor run | False | Virtual controller |
| `DO_TankInletValve` | BOOL | Product tank inlet valve open | False | Virtual controller |
| `DO_LampGreen` | BOOL | Stack light green | False | Virtual controller |
| `DO_LampAmber` | BOOL | Stack light amber | False | Virtual controller |
| `DO_LampRed` | BOOL | Stack light red | False | Virtual controller |
| `DO_Buzzer` | BOOL | Alarm horn | False | Virtual controller |

## Analog outputs

| Tag | Type | Meaning | Default | Simulated source |
|---|---|---|---|---|
| `AO_PumpVolume_1` | REAL | Pump 1: dose volume setpoint (incl. weight correction) | 0 | Virtual controller |
| `AO_PumpVolume_2` | REAL | Pump 2: dose volume setpoint (incl. weight correction) | 0 | Virtual controller |
| `AO_PumpVolume_3` | REAL | Pump 3: dose volume setpoint (incl. weight correction) | 0 | Virtual controller |
| `AO_PumpVolume_4` | REAL | Pump 4: dose volume setpoint (incl. weight correction) | 0 | Virtual controller |

## Notes

- `_n` tags exist once per head (1 to 4). Slot n of every station group is served by head n.
- `DI_EStopHealthy` and `DI_DoorsClosed` are **status feedback** from a separate safety system. They are not safety-rated in this project and the controller does not implement a safety function.
- Safe output state (`safeOutputs()`): every DO is FALSE and every AO is 0. Each scan starts from this image; the cycle, jog and utility logic then set only the outputs they need. In ABORTING/ABORTED the image is reset to safe again at the end of the scan and only the stack lamps and horn are driven (tank inlet closed, outfeed stopped).
- Analog values are engineering units (g, N·cm, %, mL). Scaling from raw counts is a hardware task and is not modelled.

# 03 · Sequence description

Source: [`packages/controller/src/controller.ts`](../packages/controller/src/controller.ts). ST mirror: [`plc/codesys/PRG_Main.st`](../plc/codesys/PRG_Main.st) and the `FB_*` blocks.

## 1. Scan order

`VirtualController.scan(inputs, dtMs, nowMs)` is one PLC scan. The simulation calls it every 20 ms. The order is fixed:

| Step | What runs | Notes |
|---|---|---|
| 1 | Pushbutton edges | STOP always acts (from the states listed in §2). START and RESET need an HMI session. RESET in ABORTED acts as CLEAR. |
| 2 | Alarm conditions | Level alarms evaluated from the input image (ALM-001…ALM-019, ALM-021). |
| 3 | Alarm reactions | ABORT wins over HOLD. A HOLD alarm in EXECUTE/UNHOLDING/COMPLETING enters HOLDING; in SUSPENDED/STARTING it enters HELD. |
| 4 | PackML state machine | Timed and conditional transitions (§2). |
| 5 | Machine cycle and stations | Starts from the safe output image. Cycle runs in EXECUTE, COMPLETING, HOLDING and STOPPING; homing runs in RESETTING. |
| 6 | Reject and outfeed confirmation | Pulses from the reject chute and outfeed photoeyes are matched against pending bottles. |
| 7 | Jog | MAINTENANCE only. |
| — | Reactions again | Event alarms raised in steps 5–7 (timeouts, rejects) act in the same scan. |
| 8 | Outputs and stack light | In ABORTING/ABORTED the image is reset to safe. Tank inlet hysteresis 40 %/80 %. |
| 9 | Time accounting | Running, held, suspended, stopped and fault time for OEE. |

The controller never reads the wall clock or `Math.random`. Two runs with the same seed and commands give the same trace hash (FAT-21).

## 2. PackML state model

| No. | State | Entered by | Leaves when |
|---|---|---|---|
| 2 | STOPPED | Start-up, STOPPING, CLEARING, failed check | RESET (alarms reset, line clearance confirmed) → RESETTING |
| 15 | RESETTING | RESET | Home position and permissives after ≥ 500 ms → IDLE; after 5 s → ALM-022, STOPPED |
| 4 | IDLE | RESETTING | START → STARTING |
| 3 | STARTING | START | Permissives and session hold for 600 ms → EXECUTE; otherwise ALM-022, STOPPED |
| 6 | EXECUTE | STARTING, UNHOLDING, SUSPENDED | Target covered → COMPLETING; suspend condition → SUSPENDED (at WAIT) |
| 5 | SUSPENDED | Upstream/downstream condition | Condition clear for 1 s → EXECUTE |
| 10 | HOLDING | HOLD command or HOLD alarm | Cycle reaches WAIT or SETTLE → HELD |
| 11 | HELD | HOLDING | UNHOLD (hold alarms acknowledged and cleared, permissives OK) → UNHOLDING |
| 12 | UNHOLDING | UNHOLD | 300 ms → EXECUTE |
| 16 | COMPLETING | Target covered | Machine empty at WAIT → COMPLETE |
| 17 | COMPLETE | COMPLETING | RESET → RESETTING |
| 7 | STOPPING | STOP | Cycle reaches WAIT or SETTLE → STOPPED |
| 8 | ABORTING | ABORT alarm (from any state except ABORTING/ABORTED/STOPPED) | 300 ms → ABORTED |
| 9 | ABORTED | ABORTING | CLEAR (abort alarms acknowledged and cleared) → CLEARING |
| 1 | CLEARING | CLEAR | 300 ms → STOPPED |

Numbers are the PackML state numbers used in `E_PackMLState` in [`DUT_Types.st`](../plc/codesys/DUT_Types.st).

An ABORT alarm while STOPPED cancels a running jog and blocks RESET, but does not change the state.

### Commands and preconditions

| Command | Accepted when |
|---|---|
| START | IDLE, PRODUCTION mode, user logged in, batch loaded, target not reached, line clearance done, permissives OK, no ABORT alarm, no unreset HOLD alarm, tank not low-low |
| STOP | IDLE, RESETTING, STARTING, EXECUTE, HOLDING, HELD, UNHOLDING, SUSPENDED, COMPLETING, COMPLETE. Allowed without a session. |
| HOLD | EXECUTE or UNHOLDING (→ HOLDING); SUSPENDED (→ HELD) |
| UNHOLD | HELD, hold alarms inactive and acknowledged, permissives OK. Resets the consecutive-reject count of held nozzles; a correction at its limit is set back to 1.000. |
| RESET | STOPPED or COMPLETE, no line clearance pending, every latched alarm inactive and acknowledged |
| CLEAR | ABORTED, abort alarms inactive and acknowledged |
| CONFIRM_LINE_CLEARANCE | STOPPED or ABORTED, no bottle sensed at the infeed, every load cell below 5 g. Tracked bottles are written off as *cleared*. |
| SET_MODE | STOPPED or IDLE |
| SET_PARAM | Inside the validated range; `weightControl` and `batchTarget` only in STOPPED, IDLE or COMPLETE. Otherwise ALM-020. |
| JOG_* / TEST_REJECT | MAINTENANCE mode, STOPPED or IDLE, permissives OK, no ABORT alarm, no other jog running. JOG_INDEX also needs an empty machine. |

Role permissions are checked before the controller sees the command (see [05-HMI-SCREENS.md](05-HMI-SCREENS.md) §3).

## 3. Machine cycle

One cycle advances four bottles by one station group. It runs as a four-step chain:

```
WAIT ──► INDEX ──► SETTLE ──► WORK ──► WAIT
```

| Step | Action | Supervision |
|---|---|---|
| WAIT | Wait until index in position, nozzle beam up, capping head up, reject pushers home, no pump busy, and the minimum cycle time (60 000 / cycle-rate limit ms) has passed. Check suspend conditions. Hand good bottles at discharge to the outfeed check. | — |
| INDEX | `DO_IndexStart`; `DO_InfeedEnable` if more bottles are wanted. Shift the register by one group; create a record for each bottle sensed at the infeed. | ALM-004 after 1500 ms |
| SETTLE | 200 ms for the load cells to settle. | — |
| WORK | Read tare-in, tare-out and vision once. Run fill, cap and reject in parallel; return to WAIT when all three are done. | per station |

### Stations in WORK

| Station | Sub-steps | Timeout |
|---|---|---|
| Tare-in | Weigh; outside the recipe tare window → reject reason TARE, bottle will not be filled | — |
| Fill | DIVE (`DO_NozzleDive`) → DOSE (`DO_PumpDose_n` for bottles that are present and not rejected; volume `AO_PumpVolume_n` = recipe × trim × nozzle correction) → UP | Beam: ALM-006 after 800 ms. Dose: ALM-021 after computed dose time + 500 ms |
| Cap | DOWN (`DO_CapperDown`) → SPIN (`DO_CapperSpin`, 420 ms, torque read) → UP. Torque outside recipe limits → reject reason CAP_TORQUE | ALM-007 after 800 ms |
| Tare-out | Net = gross − tare − cap mass. Outside tolerance → UNDERFILL or OVERFILL. Feeds weight control (§4). | — |
| Vision | `DI_VisCapOK_n` false → reject reason CAP_VISION | — |
| Discharge | Rejected bottles: `DO_RejectPush_n`, then wait for a `DI_RejectConfirm` pulse per bottle | ALM-008 after 800 ms |

Good bottles leave the discharge on the next index and must each produce a `DI_OutfeedCount` pulse within 1500 ms; otherwise ALM-009. An outfeed pulse with no good bottle expected also raises ALM-009.

Only the first reject reason is kept per bottle.

## 4. Weight control

Per nozzle, from the tare-out net weight, when `weightControl = 1`:

- **Coarse** (bottle out of tolerance): correct at once with gain 1.0.
- **Fine** (in tolerance): average three samples; correct with gain 0.5 if the mean error exceeds the 0.3 % deadband.
- New correction = old / (1 + gain × error), clamped to 1 ± 6 %. Reaching the clamp raises ALM-011 (HOLD).
- Each correction increments the nozzle's *generation*. A bottle filled under an older generation is weighed but does not drive another correction, so a correction is never applied twice for the same error.
- Bottles already rejected for tare or cap do not update nozzle statistics.
- Four consecutive weight rejects on one nozzle raise ALM-010 (HOLD), whether or not weight control is on.

## 5. Batch, target and completion

- The infeed releases bottles while good + good-in-machine < target (target 0 = unlimited).
- When no more bottles are wanted, EXECUTE enters COMPLETING. The cycle keeps indexing without infeed until the machine is empty, then the line enters COMPLETE.
- Reconciliation: loaded = good + rejected + cleared + in machine. See [06-FAT-PLAN.md](06-FAT-PLAN.md) FAT-17.

## 6. Abort and line clearance

On an ABORT alarm the cycle chain is dropped at once and every output goes safe. If bottles were tracked or a move was in progress, line clearance becomes pending. Recovery:

1. Remove the cause and acknowledge the alarm.
2. CLEAR → CLEARING → STOPPED.
3. Remove every bottle; confirm line clearance (sensors must show the machine empty).
4. RESET → RESETTING (homing) → IDLE.
5. START.

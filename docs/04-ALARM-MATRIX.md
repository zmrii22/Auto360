# 04 · Alarm matrix

Single source: [`packages/contracts/src/alarms.ts`](../packages/contracts/src/alarms.ts). Generated copy: [`plc/alarm_matrix.csv`](../plc/alarm_matrix.csv) (`npm run plc:export`). ST: `FB_AlarmManager` in [`plc/codesys/FB_AlarmManager.st`](../plc/codesys/FB_AlarmManager.st), codes in `E_AlarmCode`.

## Reactions

| Action | PackML reaction | Recovery |
|---|---|---|
| ABORT | ABORTING → ABORTED at once; all outputs safe | Remove cause, acknowledge, CLEAR, line clearance, RESET, START |
| HOLD | HOLDING; the current cycle finishes, then HELD | Remove cause, acknowledge, UNHOLD |
| SUSPEND | SUSPENDED at the next cycle boundary | Automatic, 1 s after the condition clears |
| NONE | Information only | Acknowledge |

**Latching** alarms stay listed after the condition clears until they are acknowledged and then reset by CLEAR (ABORT), UNHOLD (HOLD) or RESET. Non-latching alarms leave the list when the condition clears and they are acknowledged.

The horn (`DO_Buzzer`) sounds while any MEDIUM or higher alarm is unacknowledged. The red lamp is on in ABORTING/ABORTED or while a HIGH or CRITICAL alarm is present.

## Matrix

| ID | Title | Severity | Action | Latching | Source | Trigger |
|---|---|---|---|---|---|---|
| ALM-001 | E-stop feedback not healthy | CRITICAL | ABORT | Yes | `DI_EStopHealthy` | DI_EStopHealthy = FALSE |
| ALM-002 | Guard door open | CRITICAL | ABORT | Yes | `DI_DoorsClosed` | DI_DoorsClosed = FALSE |
| ALM-003 | Index servo fault | CRITICAL | ABORT | Yes | `DI_IndexServoFault / DI_IndexServoReady` | Servo fault TRUE, or servo ready lost while not stopped |
| ALM-004 | Index move timeout (jam) | HIGH | ABORT | Yes | `DI_IndexInPosition` | Index commanded but not in position within the move timeout |
| ALM-005 | Compressed air low | HIGH | ABORT | Yes | `DI_AirHealthy` | DI_AirHealthy = FALSE |
| ALM-006 | Nozzle beam position timeout | HIGH | ABORT | Yes | `DI_NozzleBeamDown / DI_NozzleBeamUp` | Beam commanded but end position not reached in time |
| ALM-007 | Capping head position timeout | HIGH | ABORT | Yes | `DI_CapperDown / DI_CapperUp` | Capping head commanded but end position not reached in time |
| ALM-008 | Reject not verified | CRITICAL | ABORT | Yes | `DI_RejectConfirm` | Fewer reject-chute confirmations than rejected bottles within the window |
| ALM-009 | Outfeed count mismatch | HIGH | ABORT | Yes | `DI_OutfeedCount` | Outfeed photoeye count differs from the good bottles discharged |
| ALM-010 | Repeated fill rejects on one nozzle | HIGH | HOLD | Yes | `Check-weigher` | 4 consecutive weight rejects from the same nozzle |
| ALM-011 | Weight-control correction at limit | HIGH | HOLD | Yes | `FB_CheckWeigher` | A nozzle correction factor reached its ±6 % limit |
| ALM-012 | Product tank low | WARNING | NONE | No | `DI_TankLow` | DI_TankLow = TRUE |
| ALM-013 | Product tank low-low | MEDIUM | SUSPEND | No | `DI_TankLowLow` | DI_TankLowLow = TRUE |
| ALM-014 | Infeed starved | WARNING | SUSPEND | No | `DI_InfeedBottlesOK` | Not enough empty bottles at the infeed for one index |
| ALM-015 | Outfeed full | WARNING | SUSPEND | No | `DI_OutfeedFull` | DI_OutfeedFull = TRUE |
| ALM-016 | Cap chute empty | MEDIUM | SUSPEND | No | `DI_CapChuteOK` | DI_CapChuteOK = FALSE |
| ALM-017 | Load cell fault | HIGH | ABORT | Yes | `AI_TareIn_n / AI_Gross_n` | A load cell reading out of range (below −5 g or above 1000 g) |
| ALM-018 | Bottle down at infeed | MEDIUM | HOLD | Yes | `DI_BottleDown` | DI_BottleDown = TRUE |
| ALM-019 | Vision system not ready | HIGH | ABORT | Yes | `DI_VisionReady` | DI_VisionReady = FALSE |
| ALM-020 | Setting rejected | WARNING | NONE | No | `HMI setpoints` | Value outside its validated range or not allowed in the current state |
| ALM-021 | Dosing pump fault | HIGH | ABORT | Yes | `DI_PumpReady / DI_PumpBusy_n` | Pumps not ready, or a dose did not finish within its timeout |
| ALM-022 | Start-up check failed | HIGH | NONE | Yes | `STARTING / RESETTING` | A permissive was missing during RESETTING or STARTING |

## Cause and operator response

### ALM-001 · E-stop feedback not healthy

- **Probable cause:** Simulated emergency stop operated. Status feedback only; the safety function belongs to a separate safety system.
- **Operator action:** Find out why the E-stop was operated. Release it only when the machine is safe.
- **Recovery:**
  1. Release the simulated E-stop (Simulation panel → E-stop: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-002 · Guard door open

- **Probable cause:** A polycarbonate guard door was opened, or its interlock feedback was lost.
- **Operator action:** Close the guard door. Check the interlock switch.
- **Recovery:**
  1. Close the simulated guard door (Simulation panel → Door open: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-003 · Index servo fault

- **Probable cause:** Index servo drive tripped (following error, overcurrent or lost enable).
- **Operator action:** Read the drive fault code and clear it.
- **Recovery:**
  1. Clear the drive fault (Simulation panel → Index servo fault: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-004 · Index move timeout (jam)

- **Probable cause:** Bottle jammed between the pitch conveyor and a guide rail.
- **Operator action:** Clear the jam. Every bottle in the machine is treated as suspect.
- **Recovery:**
  1. Clear the jam (Simulation panel → Index jam: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-005 · Compressed air low

- **Probable cause:** Supply pressure below threshold: regulator, leak or compressor issue.
- **Operator action:** Restore the air supply. Nozzle beam, capper and reject pushers are pneumatic.
- **Recovery:**
  1. Restore air (Simulation panel → Low air: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-006 · Nozzle beam position timeout

- **Probable cause:** Beam cylinder sticking, reed switch failed or valve not switching.
- **Operator action:** Check the nozzle beam cylinder, its sensors and valve.
- **Recovery:**
  1. Free the beam (Simulation panel → Nozzle beam stuck: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-007 · Capping head position timeout

- **Probable cause:** Capping head slide sticking or position sensor failed.
- **Operator action:** Check the capping head slide and its sensors.
- **Recovery:**
  1. Free the capper (Simulation panel → Capper stuck: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-008 · Reject not verified

- **Probable cause:** Reject pusher failed to extend, or the chute sensor missed the bottle. A rejected bottle may have reached the outfeed.
- **Operator action:** Quarantine the outfeed table. Inspect the reject pushers and chute sensor.
- **Recovery:**
  1. Repair the pusher (Simulation panel → Reject pusher stuck: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-009 · Outfeed count mismatch

- **Probable cause:** Bottle fell over at discharge, or the outfeed sensor failed.
- **Operator action:** Check the discharge area and the outfeed photoeye. Reconcile the count by hand.
- **Recovery:**
  1. Inspect the outfeed.
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-010 · Repeated fill rejects on one nozzle

- **Probable cause:** Nozzle blocked or dripping, pump seal worn, or air in the product line.
- **Operator action:** Inspect the named nozzle and pump. Weight control could not correct it.
- **Recovery:**
  1. Inspect the nozzle and pump (Simulation panel → Nozzle drift: clear).
  2. Acknowledge the alarm.
  3. Press UNHOLD.

### ALM-011 · Weight-control correction at limit

- **Probable cause:** Dosing has drifted further than closed-loop control is allowed to compensate.
- **Operator action:** Inspect the nozzle and pump before production continues.
- **Recovery:**
  1. Inspect the named nozzle and pump.
  2. Acknowledge the alarm.
  3. Press UNHOLD.

### ALM-012 · Product tank low

- **Probable cause:** Product supply to the buffer tank is not keeping up.
- **Operator action:** Check the product supply from the preparation vessel.
- **Recovery:**
  1. Restore supply (Simulation panel → Tank supply fail: clear).
  2. Acknowledge.

### ALM-013 · Product tank low-low

- **Probable cause:** Buffer tank nearly empty; the pumps would draw air.
- **Operator action:** Restore product supply. The line resumes by itself once the level recovers.
- **Recovery:**
  1. Restore supply (Simulation panel → Tank supply fail: clear).
  2. Wait for the level to recover. The line resumes automatically.

### ALM-014 · Infeed starved

- **Probable cause:** Upstream unscrambler stopped or empty.
- **Operator action:** Restore bottle supply. The line resumes by itself.
- **Recovery:**
  1. Restore supply (Simulation panel → Infeed starved: clear).

### ALM-015 · Outfeed full

- **Probable cause:** Downstream labeller or cartoner stopped.
- **Operator action:** Clear the outfeed. The line resumes by itself.
- **Recovery:**
  1. Clear the outfeed (Simulation panel → Outfeed blocked: clear).

### ALM-016 · Cap chute empty

- **Probable cause:** Cap sorting bowl empty or stopped.
- **Operator action:** Refill the cap bowl. The line resumes by itself.
- **Recovery:**
  1. Refill caps (Simulation panel → Cap chute empty: clear).

### ALM-017 · Load cell fault

- **Probable cause:** Load cell overload, cable fault or amplifier failure.
- **Operator action:** Inspect the named weighing cell. Weight results since the fault are invalid.
- **Recovery:**
  1. Repair the cell (Simulation panel → Load cell fault: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-018 · Bottle down at infeed

- **Probable cause:** A bottle toppled in the infeed and would jam the index.
- **Operator action:** Open the infeed access and remove the fallen bottle.
- **Recovery:**
  1. Remove the bottle (Simulation panel → Bottle down: clear).
  2. Acknowledge the alarm.
  3. Press UNHOLD.

### ALM-019 · Vision system not ready

- **Probable cause:** Camera offline or inspection program not loaded. Cap inspection cannot be trusted.
- **Operator action:** Restore the vision system.
- **Recovery:**
  1. Restore vision (Simulation panel → Vision fault: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-020 · Setting rejected

- **Probable cause:** A setpoint was entered outside its limits.
- **Operator action:** Enter a value within the shown limits. The previous value was kept.
- **Recovery:**
  1. Correct the value.
  2. Acknowledge.

### ALM-021 · Dosing pump fault

- **Probable cause:** Pump servo fault or blocked valve.
- **Operator action:** Inspect the pump drives. Bottles filled since the fault are suspect.
- **Recovery:**
  1. Clear the pump fault (Simulation panel → Pump fault: clear).
  2. Acknowledge the alarm.
  3. Press CLEAR. The machine goes to STOPPED.
  4. Remove every bottle from the machine and confirm line clearance.
  5. Press RESET, then START.

### ALM-022 · Start-up check failed

- **Probable cause:** Machine not homed, utility missing or tank empty when the check ran.
- **Operator action:** Read the missing permissive in the alarm detail and restore it.
- **Recovery:**
  1. Restore the missing permissive.
  2. Acknowledge.
  3. Press RESET or START again.

## Verification

Alarms exercised by the virtual FAT: ALM-002 (FAT-14, FAT-21), ALM-001 (FAT-15), ALM-004 (FAT-16), ALM-008 (FAT-09), ALM-010 (FAT-23), ALM-012 and ALM-013 (FAT-13), ALM-014 (FAT-10), ALM-015 (FAT-11), ALM-016 (FAT-12), ALM-018 (FAT-22), ALM-020 (FAT-18). Not yet exercised by a dedicated FAT scenario or unit test: ALM-003, ALM-005, ALM-006, ALM-007, ALM-009, ALM-011, ALM-017, ALM-019, ALM-021, ALM-022. Their triggers can be injected by hand from the Simulation panel; adding scenarios for them is open work.

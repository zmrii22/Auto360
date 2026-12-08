# 03 · Sequence of operation

Implemented in `VirtualController.sequence()` (TS, tested) and `FB_MachineSequence.st` (ST, not compiled).

## States

| State | Entry | Outputs | Exit |
|---|---|---|---|
| **IDLE** | power-up, end of stop, accepted RESET | all off; amber lamp when ready or in MANUAL | START edge in AUTO with permissives → PRECHECK |
| **PRECHECK** | START edge | all off, amber | checks stable 600 ms → RUNNING; STOP → IDLE; 3 s timeout → FAULT (ALM-013) |
| **RUNNING** | precheck passed | belt run at setpoint, feeder enabled, diverters by tracking, green | STOP / batch complete + 1.5 s run-out / lane full with rule PAUSE → STOPPING |
| **STOPPING** | stop request | feeder off, speed ref 0, run held until standstill, amber | actual speed ≤ 0.01 m/s → IDLE |
| **FAULT** | any tripping alarm, from any state | all motion off, diverters retract, red | RESET edge with every latching alarm cleared and acknowledged → IDLE |

**Permissives** (all required for START): E-stop healthy, guard closed, air healthy, drive ready and not faulted, both diverters home, controller link alive, no latched fault, lanes available (rule PAUSE only).

## Scan order (one 20 ms scan)

1. Edge detection; HMI pulses consumed as one-scan events.
2. Link supervision (heartbeat ≤ 1 s).
3. Stall supervision (speed < 20 % of reference for 1.5 s while running → ALM-005).
4. Product tracking: entry, classification, diverter decisions, exit confirmation, supervision.
5. Diverter step chains (feedback timeout 600 ms → ALM-007).
6. Alarm evaluation (level conditions + detection events).
7. Fault trip: any tripping alarm forces FAULT.
8. Sequence step.
9. Output image written; lamps and buzzer derived from state and alarms.

## Normal cycle

1. Operator presses START (or F2). The edge is accepted only in IDLE + AUTO + permissives.
2. PRECHECK confirms the drive, air, diverters, guard and E-stop are stable for 600 ms.
3. RUNNING: the feeder releases a product every `feedIntervalMs` when the infeed is clear.
4. Entry photoeye edge creates a tracking slot. Position = entry position + encoder delta.
5. The classifier edge inside ±0.25 m of the classifier assigns class A, B, UNKNOWN or AMBIGUOUS.
6. When the product centre reaches the diverter position minus a 0.07 m lead:
   - lane full → reroute to reject
   - diverter ready → fire and hold 320 ms
   - otherwise → missed divert, send to reject
7. The lane or reject exit photoeye confirms delivery. Only then is the product counted. Edges within 150 ms of the last accepted one are ignored.
8. STOP or batch completion → STOPPING → IDLE.

## Fault, maintenance and recovery cases

| Case | Detection | Response | Recovery |
|---|---|---|---|
| E-stop / guard lost | level, ALM-001/002 | FAULT, drive loses ready (STO modelled) | restore, ACK, RESET, fresh START |
| Drive fault | `DI_DriveFault`, ALM-003 | FAULT, belt coasts | clear drive fault, ACK, RESET |
| Low air | ALM-004 | FAULT, diverters inhibited | restore air, ACK, RESET |
| Jam | stall TON or travel watchdog, ALM-005 | FAULT, tracking purged on reset | clear jam (Clear line at standstill), ACK, RESET |
| Entry PE stuck | 2.5 s dwell with belt moving, ALM-006 | FAULT, tracking purged | fix sensor, ACK, RESET |
| Diverter feedback | 600 ms stroke timeout, ALM-007 | FAULT, tracking purged | cylinder home, ACK, RESET |
| Lane full | level switch, ALM-008 | reroute to reject or PAUSE (rule) | empty bin; PAUSE needs a fresh START |
| Link stale | 1 s heartbeat, ALM-009 | FAULT, plant receives safe outputs | link back, ACK, RESET |
| Ambiguous class | both bits, ALM-010 | product to reject | none (warning) |
| Missed exit | lane exit > 3.5 s or past reject window, ALM-011 | FAULT, tracking purged | investigate, ACK, RESET |
| Invalid setting | out-of-range value, ALM-012 | rejected, old value kept | correct the value |
| Precheck fail | 3 s timeout, ALM-013 | FAULT | fix cause, ACK, RESET |
| Untracked exit | exit edge with no slot, ALM-014 | not counted | none (warning) |

RESET never starts the machine. A START button held through the reset is ignored until it is released and pressed again (FAT-15).

## Manual mode

Manual mode is available in IDLE only, with no motion in progress.
- **Diverter jog:** extends for 600 ms. Requires E-stop, guard and air healthy, and the diverter home.
- **Conveyor jog:** runs at 0.12 m/s for 2 s at most per request.
- **In AUTO:** jog commands are rejected (FAT-17).

# 04 · Alarm matrix

**Source of truth:** `packages/contracts/src/alarms.ts`. It is exported to [`plc/alarm_matrix.csv`](../plc/alarm_matrix.csv) with the full cause, action and reset text. The Alarms screen shows the same catalogue, plus a step-by-step recovery for each alarm.

Severity is always shown by **shape and text**, never colour alone: ◆ critical, ▲ high, ■ medium, ● warning.

| ID | Title | Severity | Trips | Latching | Purges tracking | Trigger |
|---|---|---|---|---|---|---|
| ALM-001 | E-stop feedback not healthy | Critical | yes | yes | no | `DI_EStopHealthy = FALSE` |
| ALM-002 | Guard feedback lost | Critical | yes | yes | no | `DI_GuardHealthy = FALSE` |
| ALM-003 | Conveyor drive fault | Critical | yes | yes | no | `DI_DriveFault`, or drive ready lost while running |
| ALM-004 | Low air pressure | High | yes | yes | no | `DI_AirHealthy = FALSE` |
| ALM-005 | Conveyor jam | High | yes | yes | **yes** | stall (speed < 20 % ref for 1.5 s) or travel watchdog |
| ALM-006 | Entry photoeye blocked too long | High | yes | yes | **yes** | `DI_PE_Entry` > 2.5 s with belt moving |
| ALM-007 | Diverter position feedback timeout | High | yes | yes | **yes** | no extended/home feedback within 600 ms |
| ALM-008 | Lane bin full | Medium | no | no | no | `DI_LaneA_Full` or `DI_LaneB_Full` |
| ALM-009 | Controller link heartbeat stale | Critical | yes | yes | no | no heartbeat for > 1 s |
| ALM-010 | Ambiguous product class | Warning | no | no | no | both class bits TRUE |
| ALM-011 | Product missed exit confirmation | High | yes | yes | **yes** | lane exit not seen in 3.5 s, or passed reject window |
| ALM-012 | Invalid setting rejected | Warning | no | no | no | parameter out of range |
| ALM-013 | Pre-start check failed | High | yes | yes | no | PRECHECK not stable within 3 s |
| ALM-014 | Untracked product at exit | Warning | no | no | no | exit edge with no matching slot |

ALM-013 and ALM-014 extend the spec's twelve alarms.

## Lifecycle (ISA-18.2 style)

```
condition TRUE ─► ACTIVE · UNACKED ──ACK──► ACTIVE · ACKED
      │                                         │ condition clears
      │ condition clears                        ▼
      └──────► CLEARED · UNACKED ──ACK──► CLEARED · ACKED
                                              │
                    non-latching: leaves the list automatically
                    latching:     leaves the list only on RESET
```

- **Acknowledge** silences the buzzer and records that the operator has seen the alarm. It never resets anything.
- **Reset** is refused while any latching alarm is still active or unacknowledged. The HMI disables the button and states the blocking alarm. The controller also rejects the command if it arrives by another route (verified in E2E with F5).
- Detection-type faults (005, 007, 011, 013) latch at the moment of detection, so a condition that vanishes on its own still needs operator attention.

## Outputs

| Output | Rule |
|---|---|
| Red lamp | FAULT, or any critical/high alarm listed |
| Amber lamp | PRECHECK, STOPPING, or IDLE ready / MANUAL |
| Green lamp | RUNNING |
| Buzzer | any unacknowledged alarm of medium severity or worse |

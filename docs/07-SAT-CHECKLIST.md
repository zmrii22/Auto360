# 07 · Site acceptance test checklist (template)

**Status: NOT STARTED. There is no site and no real machine.** This is the checklist a site acceptance test of a real OLF-4-type line would follow once the PLC program had been compiled, the hardware built and the virtual FAT repeated on the target. Every row stays NOT STARTED until it is done on real equipment with a named witness.

Prerequisites: risk assessment and safety concept approved; electrical design verified by a qualified engineer; PLC program compiled and reviewed (see [12-PLC-VALIDATION-STATUS.md](12-PLC-VALIDATION-STATUS.md)); FAT on real hardware signed.

## A. Installation qualification (IQ)

| # | Check | Status |
|---|---|---|
| A1 | Equipment, firmware and software versions recorded against the design | NOT STARTED |
| A2 | PLC program version and checksum match the released archive | NOT STARTED |
| A3 | HMI software version matches the released build | NOT STARTED |
| A4 | Load cells calibrated with traceable weights; certificates on file | NOT STARTED |
| A5 | Utilities (air, power) connected and within specification | NOT STARTED |
| A6 | Product-contact parts match the material specification | NOT STARTED |

## B. Operational qualification (OQ)

| # | Check | Related FAT | Status |
|---|---|---|---|
| B1 | Each digital and analog point checked end to end, with actuators isolated until verified | — | NOT STARTED |
| B2 | PackML states and commands, including RESET never starting the machine | FAT-01, FAT-22 | NOT STARTED |
| B3 | E-stop and guard-door feedback abort the line (the safety function itself is tested by the safety system's own validation) | FAT-14, FAT-15 | NOT STARTED |
| B4 | Every motion timeout trips with the correct alarm | FAT-16 | NOT STARTED |
| B5 | No bottle, no fill | FAT-05 | NOT STARTED |
| B6 | Tare check rejects out-of-window bottles | FAT-06 | NOT STARTED |
| B7 | Challenge rejects (light, missing cap, slanted cap, under/overfill) all reach the reject chute and are confirmed | FAT-08 | NOT STARTED |
| B8 | Reject pusher failure aborts the line | FAT-09 | NOT STARTED |
| B9 | Suspend and resume on infeed, outfeed, cap chute and tank conditions | FAT-10 to FAT-13 | NOT STARTED |
| B10 | Access control, lockout, session timeout | FAT-02, FAT-18 | NOT STARTED |
| B11 | Audit trail complete and tamper-evident; time source synchronised | FAT-18, FAT-19 | NOT STARTED |
| B12 | Electronic signatures and release rules | FAT-20 | NOT STARTED |
| B13 | Alarm texts, actions and recovery verified for all 22 alarms | — | NOT STARTED |

## C. Performance qualification (PQ)

| # | Check | Status |
|---|---|---|
| C1 | Three consecutive batches per recipe at rated speed | NOT STARTED |
| C2 | Fill weight: every bottle in tolerance; Cpk ≥ 1.33 per nozzle | NOT STARTED |
| C3 | Weight control recovers a deliberately offset nozzle | NOT STARTED |
| C4 | Batch reconciliation balanced for every batch | NOT STARTED |
| C5 | OEE and reject rate recorded as the baseline | NOT STARTED |

## Sign-off

| Role | Name | Signature | Date |
|---|---|---|---|
| Validation | — | — | — |
| Production | — | — | — |
| Quality assurance | — | — | — |
| Engineering | — | — | — |

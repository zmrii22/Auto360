# 01 · User requirement specification (URS)

| Field | Value |
|---|---|
| Machine | OLF-4 oral liquid filling and capping line (simulated) |
| Project | AutoLine 360 |
| Revision | 0.2.0 |
| Scope | Virtual controller, plant model, HMI, GMP data layer, virtual FAT, uncompiled IEC 61131-3 ST package |
| Status | Simulation only. `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`. Not a validated computerised system. |

## 1. Process description

OLF-4 is a linear, intermittent-motion line with four heads. Every index advances a group of four bottles one station along the pitch conveyor:

| Group | Station | What happens |
|---|---|---|
| 0 | Infeed | Four empty bottles are released into the machine; presence is sensed per slot |
| 1 | Tare-in | Each empty bottle is weighed; out-of-window bottles are marked for reject and are not filled |
| 2 | Fill | The nozzle beam dives; four servo piston pumps dose the recipe volume, corrected per nozzle |
| 3 | Cap | The capping head lowers and the spindles tighten; final torque is recorded |
| 4 | Tare-out | Each filled, capped bottle is weighed; net fill = gross − tare − cap mass |
| 5 | Vision | The camera checks that each cap is present and straight |
| 6 | Discharge | Rejected bottles are pushed to the reject chute and confirmed; good bottles go to the outfeed and are counted |

Three approved recipes are master data and cannot be edited from the HMI:

| Recipe | Product | Fill | Density | Tolerance | Ideal rate |
|---|---|---|---|---|---|
| R-100 | Paracetamol oral suspension 120 mg/5 mL | 60 mL | 1.10 g/mL | ±1.5 % | 160 bpm |
| R-200 | Cough syrup | 100 mL | 1.25 g/mL | ±1.5 % | 120 bpm |
| R-300 | Oral rehydration solution | 200 mL | 1.02 g/mL | ±1.0 % | 80 bpm |

## 2. Requirements

Each requirement is verified by at least one virtual FAT scenario (see [06-FAT-PLAN.md](06-FAT-PLAN.md)).

| ID | Requirement | Verified by |
|---|---|---|
| URS-01 | The line follows the PackML state model (15 states). RESET never starts the machine; START is edge-triggered. HOLD finishes the current cycle and UNHOLD resumes it. | FAT-01, FAT-22 |
| URS-02 | With all permissives healthy the line reaches EXECUTE and runs at the set cycle-rate limit (default 40 cycles/min = 160 bottles/min). | FAT-03 |
| URS-03 | Net fill weight of every bottle is checked against the recipe tolerance. Over a 200-bottle batch the good bottles are all inside tolerance. | FAT-04 |
| URS-04 | No bottle, no fill: an empty slot is never dosed and never counted. | FAT-05 |
| URS-05 | Empty bottles outside the recipe tare window are rejected at tare-in and are not filled. | FAT-06 |
| URS-06 | Closed-loop weight control corrects each nozzle from the tare-out check-weigher, clamped to ±6 %. Four consecutive weight rejects on one nozzle, or a correction at its limit, hold the line. | FAT-07, FAT-23 |
| URS-07 | Missing or slanted caps are detected by vision and the bottle is rejected. | FAT-08 |
| URS-08 | Every rejected bottle is confirmed at the reject chute within 800 ms. A missing confirmation aborts the line, because a reject may have reached the outfeed. | FAT-08, FAT-09 |
| URS-09 | Upstream and downstream conditions (infeed starved, outfeed full, cap chute empty, tank low-low) suspend the line at a cycle boundary; it resumes on its own 1 s after the condition clears. Tank low is a warning only. | FAT-10 to FAT-13 |
| URS-10 | Loss of E-stop or guard-door status feedback aborts the line at once and drives all outputs to their safe state. Recovery needs CLEAR, line clearance, RESET and START. | FAT-14, FAT-15 |
| URS-11 | Every motion (index, nozzle beam, capping head, pumps) is supervised by a timeout; a timeout aborts the line. | FAT-16 |
| URS-12 | Commands need a logged-in user whose role permits them. STOP always works, with or without a session. Three failed logins lock the account; an administrator unlocks it. | FAT-02, FAT-18 |
| URS-13 | Every command, login, setpoint change, alarm and signature is written to a hash-chained audit trail with user, time, old and new value and reason. Any edit to a past entry is detected. | FAT-18, FAT-19 |
| URS-14 | Production runs only inside a batch (number, recipe, target). The infeed stops when the target is covered and the line goes to COMPLETE when the machine is empty. | FAT-02, FAT-17 |
| URS-15 | The batch reconciles: loaded = good + rejected + cleared + in machine. An unbalanced batch cannot be released. | FAT-17 |
| URS-16 | The batch record is signed PERFORMED (operator or supervisor) and RELEASED (supervisor, a different person, balanced reconciliation). Each signature needs re-entry of the password and is bound to a hash of the record. | FAT-20 |
| URS-17 | A run with the same seed and command list gives an identical trace hash. | FAT-21 |
| URS-18 | In MAINTENANCE mode, with the machine stopped and empty, a supervisor can jog the index, nozzle beam and capping head and test each reject pusher. Production commands are blocked in MAINTENANCE. | FAT-24 |

## 3. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | Determinism: the controller uses no wall clock and no `Math.random`. Time comes from the caller; plant randomness comes from a seeded RNG. |
| NFR-02 | Fixed tick of 20 ms. The scan order is fixed (see [03-SEQUENCE.md](03-SEQUENCE.md)). |
| NFR-03 | Every state is readable without colour (shape and text). Keyboard operation for all commands; reduced-motion respected. |
| NFR-04 | Runs on a restricted Windows laptop: Node and a browser only, no admin rights, no Docker, WSL or services. |
| NFR-05 | Reload starts a fresh simulation in STOPPED with nobody logged in. Only traces, exports and display preferences persist. |
| NFR-06 | No network traffic beyond static assets. No endpoint can command equipment. |

## 4. Out of scope

- Safety functions. E-stop and guard are status feedback inputs; the real safety system is separate and hard-wired.
- Electrical design: no terminals, voltages or wiring.
- A real communications bridge (an example Modbus map exists, disabled by default).
- Validation under 21 CFR Part 11 or EU GMP Annex 11. The GMP layer demonstrates the intent of these rules; it is not a validated system and the demo accounts are not security.

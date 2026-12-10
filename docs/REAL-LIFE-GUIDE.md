# Real-life guide: how OLF-4 maps to a real filling line, and how to explain it

This project has no real hardware, but every part of it stands for something that exists on a real pharmaceutical line. This guide maps each simulated part to the real thing and gives you plain-language explanations to practise out loud.

The rule throughout: **describe what the real thing does, then say how the project models it, then say what is not proven.**

---

## 1. Where OLF-4 sits in a real line

A real oral liquid packaging line is several machines joined by conveyors:

```
Bottle       Air rinse /     FILLER  →  CAPPER  →  CHECK-     →  Labeller  →  Cartoner  →  Case
unscrambler  bottle cleaner  (pumps)    (screw)    WEIGHER +                  (leaflet +    packer
                                                   VISION                     carton)
             └──────────────── OLF-4 covers this part ────────────────┘
```

OLF-4 is a **monoblock**: filling, capping, weighing, inspection and reject in one machine with one PLC. The machines before and after are modelled only as signals:

| Signal | Meaning |
|---|---|
| `DI_InfeedBottlesOK` | Enough bottles are coming from upstream |
| `DI_OutfeedFull` | Downstream (labeller) is backed up |
| `DI_CapChuteOK` | The cap sorter is feeding caps |

That is how it works in real life too. Machines on a line exchange simple ready/blocked signals, usually over a fieldbus or hard-wired I/O.

**How to say it:** "OLF-4 is the filling and capping monoblock in the middle of the line. Upstream and downstream machines are represented by their handshake signals, so the machine suspends itself when it's starved or blocked."

---

## 2. The automation layers: real vs simulated

| Layer | In a real plant | In this project | What is not real |
|---|---|---|---|
| **Field devices** | Sensors, servo drives, load cells, camera, valves, cylinders | `packages/mechanics`, a plant model with timing, noise and faults | No real physics, no electrical noise, no wear |
| **PLC** | Industrial controller running a scan cycle | `packages/controller` (TypeScript, runs in the browser) and `plc/codesys/*.st` (IEC 61131-3 code) | ST never compiled or run (`NOT_VERIFIED`) |
| **Safety system** | Safety relay or safety PLC, hard-wired E-stops, door interlocks | Only two status inputs: `DI_EStopHealthy`, `DI_DoorsClosed` | **No safety function at all.** The PLC only reacts to the status. |
| **HMI** | Touch panel on the machine | `apps/web`, the React HMI | Runs in a browser, not on a panel |
| **SCADA / MES** | Server software: users, audit trail, batch records, e-signatures | `packages/simulation/src/gmp.ts` | Not validated; demo passwords; data lost on reload |
| **Network** | Industrial Ethernet or fieldbus between PLC, drives, HMI and SCADA | An in-process function call; an example Modbus map | No network at all |

**How to say it:** "I built every layer of the automation pyramid in software: plant, PLC, HMI and the batch/audit layer. The PLC logic is written twice: in TypeScript so I could test it automatically, and in Structured Text for a real PLC. Safety is deliberately left out, because on a real machine it's a separate, hard-wired, certified system."

---

## 3. The real devices behind each signal

Generic device types only. Choosing actual models, wiring and ratings is the electrical engineer's job.

| Signals | Real device | What it does |
|---|---|---|
| `DI_BottlePresent_n`, `DI_RejectConfirm`, `DI_OutfeedCount` | Photoelectric sensors | Light beam broken by a bottle → input ON |
| `DI_NozzleBeamUp/Down`, `DI_CapperUp/Down`, `DI_RejectPushersHome` | Magnetic (reed) sensors on pneumatic cylinders | Tell the PLC the cylinder reached its end position |
| `DO_NozzleDive`, `DO_CapperDown`, `DO_RejectPush_n` | Solenoid valves | PLC output switches air into the cylinder |
| `DO_IndexStart`, `DI_IndexInPosition`, `DI_IndexServoReady/Fault` | Servo drive and motor | PLC says "move one pitch"; the drive does the motion and reports "in position" |
| `DO_PumpDose_n`, `AO_PumpVolume_n`, `DI_PumpBusy_n` | Servo-driven piston pumps | PLC sends the volume and a start pulse; the pump reports busy until the dose is done |
| `AI_TareIn_n`, `AI_Gross_n` | Load cells with a weighing amplifier | Weight in grams, read after the bottle settles |
| `AI_CapTorque_n` | Capping spindles with a torque-controlled drive | Final tightening torque |
| `DI_VisionReady`, `DI_VisCapOK_n` | Smart camera | Takes a picture, decides OK/NOK, sends one bit per bottle |
| `DI_TankLow`, `DI_TankLowLow`, `AI_TankLevel`, `DO_TankInletValve` | Level switches, level transmitter, valve | Keeps product in the buffer tank above the pumps |
| `DO_LampGreen/Amber/Red`, `DO_Buzzer` | Stack light and horn | State shown on top of the machine |

**How to say it (pick one example):** "Take the nozzle beam. The PLC switches a solenoid valve, the cylinder moves down, and a reed switch confirms it's at the bottom. If that confirmation doesn't arrive in 800 ms, the PLC raises ALM-006 and aborts, because something is stuck. Every motion on the machine is supervised like that."

---

## 4. One bottle's journey: the story to tell

Practise telling this in about 90 seconds. It shows you understand the process, not just the code.

1. **Infeed.** Four bottles are released into the machine. Each slot has a photoeye; an empty slot is remembered as empty.
2. **Index.** The servo moves all bottles one station forward. The PLC shifts its **shift register** at the same moment, so it always knows which bottle is where.
3. **Tare-in.** Each empty bottle is weighed. A bottle that's too light or too heavy (wrong bottle, broken bottle) is marked reject and **will not be filled**.
4. **Fill.** The nozzles dive into the bottles and the piston pumps dose. **No bottle, no fill:** an empty slot or a rejected bottle is never dosed.
5. **Cap.** The capping head comes down and the spindles screw the caps on. The final torque is checked.
6. **Tare-out (check-weigher).** The full bottle is weighed. Net fill = gross − empty weight − cap. Outside tolerance → reject. This weight also **corrects that nozzle's pump** for the next bottles (closed-loop weight control).
7. **Vision.** The camera checks the cap is present and straight.
8. **Discharge.** Rejected bottles are pushed into the reject chute, and a sensor must **confirm each one arrived**. If not, the machine aborts, because a bad bottle might have gone to the customer. Good bottles go to the outfeed and are counted.

Every number on the Batch page comes from this journey: loaded = good + rejected + cleared + still in the machine. That's **reconciliation**, and in pharma it must balance before a batch can be released.

---

## 5. Key concepts in two sentences each

| Concept | Two-sentence explanation |
|---|---|
| **Scan cycle** | A PLC reads all inputs, runs the program once, then writes all outputs, over and over, every few milliseconds. My controller does exactly that every 20 ms, in a fixed order. |
| **PackML** | An industry standard set of machine states (STOPPED, IDLE, EXECUTE, HELD, ABORTED…) so every machine on a line behaves and reports the same way. It makes integration and OEE reporting consistent across vendors. |
| **Abort vs hold vs suspend** | Abort is for faults that make the machine unsafe or the product suspect: everything stops now. Hold is a controlled pause for a problem the operator must fix; suspend is an automatic pause for upstream/downstream conditions that resolves by itself. |
| **Shift register** | A table in the PLC that moves one position each time the machine indexes, so each bottle's data travels with it. It's how the reject pusher knows which bottle to push. |
| **Step chain / sequence** | A `CASE` statement where each step waits for a sensor or timer before moving on. Each step has a timeout, so a stuck mechanism becomes an alarm instead of a silent freeze. |
| **Weight control** | The check-weigher measures each bottle and adjusts that nozzle's pump volume to bring the average back to target. It's limited to ±6 %: beyond that, something is wrong mechanically and a person must look. |
| **Reject verification** | It's not enough to fire the pusher; a sensor in the chute must confirm the bottle arrived. Regulators expect a failed reject to stop the line. |
| **Line clearance** | After an abort, every bottle in the machine is suspect, so the operator removes them and confirms the machine is empty. Those bottles are counted as "cleared" so the numbers still balance. |
| **Latching alarm** | The alarm stays on screen after the cause goes away until someone acknowledges and resets it. That way an intermittent fault is never missed. |
| **Audit trail** | A record of who did what, when, the old and new value, and why. Each entry contains the hash of the previous one, so any later edit is detectable. |
| **Electronic signature** | Re-entering your password to approve a record, with the meaning stated (performed, released). The releaser must be a different, authorised person. |
| **ALCOA+** | Data must be Attributable, Legible, Contemporaneous, Original, Accurate, plus complete, consistent, enduring and available. It's the data-integrity checklist inspectors use. |
| **OEE** | Availability × performance × quality. It shows how much of the planned time actually produced good bottles. |

---

## 6. How a real project runs, and which document matches each step

| Real project phase | What happens | Your document |
|---|---|---|
| URS (user requirement specification) | Customer says what the machine must do | [01-SRS.md](01-SRS.md) |
| FDS (functional design) | Vendor describes I/O, sequence, alarms, screens | [02](02-IO-LIST.md), [03](03-SEQUENCE.md), [04](04-ALARM-MATRIX.md), [05](05-HMI-SCREENS.md) |
| Software build | PLC and HMI programming | `plc/codesys/`, `packages/controller`, `apps/web`; [10-PROGRAMMING-REPORT.md](10-PROGRAMMING-REPORT.md) |
| FAT (factory acceptance test) | Customer tests the machine at the vendor's factory | [06-FAT-PLAN.md](06-FAT-PLAN.md) (virtual only) |
| SAT (site acceptance test) | Tested again after installation at the plant | [07-SAT-CHECKLIST.md](07-SAT-CHECKLIST.md) (template, not started) |
| IQ / OQ / PQ | Pharma qualification: installed right, operates right, performs consistently | Rows in [07-SAT-CHECKLIST.md](07-SAT-CHECKLIST.md) |
| Handover | Manuals, backups, change control | [11-BACKUP-RESTORE.md](11-BACKUP-RESTORE.md) |

**How to say it:** "I followed the same document trail a machine builder would: URS, functional design, code, FAT. Every URS requirement traces to at least one FAT scenario. What I couldn't do without hardware is the SAT and qualification, so those are templates marked NOT STARTED."

---

## 7. What is different in real life (say this before they ask)

| Area | Real life | This project |
|---|---|---|
| Timing | Scan times vary; sensors bounce; drives lag | Fixed 20 ms tick, ideal signals with modelled delays and noise |
| Products | Foaming, dripping, viscosity changes with temperature | Fixed density, random weight noise per nozzle |
| Mechanics | Wear, misalignment, changeover parts | Faults injected on purpose |
| Safety | Certified safety circuits, risk assessment | Not modelled; status inputs only |
| PLC | Vendor IDE, compile, download, online monitoring | ST written but not compiled |
| Network | Ethernet/IP, PROFINET, Modbus TCP, OPC UA | None; example Modbus map only |
| GMP | Validated SCADA/MES, secure accounts, backups | Demonstration only |

**How to say it:** "The simulation is ideal in ways real machines aren't. On a real line I'd expect sensor bounce, product foaming at the nozzle, and drive tuning issues. Those are things you only learn at commissioning, and that's what I want to learn next."

---

## 8. Practice questions (deeper than the interview guide)

**"Why does the reject need a confirmation sensor?"**
Because firing the pusher doesn't prove the bottle left. If the pusher sticks, a bad bottle goes to the customer. Verified rejection is a GMP expectation, so a missed confirmation aborts the line (ALM-008, FAT-09).

**"What happens if the servo jams mid-index?"**
The PLC started a timer when it commanded the move. If "in position" doesn't come within 1.5 s, it raises ALM-004 and aborts. On RESET the controller first finishes the partial move, so the conveyor is back on pitch before production restarts (FAT-16).

**"Why HOLD for four consecutive rejects, not ABORT?"**
Nothing is unsafe and no bad product escaped, because every reject was caught. But four in a row means the nozzle or pump has a real problem, so the operator must inspect it. HOLD finishes the current cycle cleanly and lets production resume after UNHOLD.

**"How does the HMI know the state without computing it?"**
It only displays the controller's snapshot and sends commands. All decisions are in the controller, the same as a real HMI reading PLC tags. That way the HMI can't make the machine do something the PLC wouldn't allow.

**"What would you check first if fill weights drift?"**
The per-nozzle chart on the Quality page: is it one nozzle or all four? If it's one nozzle, look at the pump seal, nozzle drip or air in that line. If it's all four, look at product temperature or density, or the tank level. Then check whether weight control is on and how close the correction is to its limit.

**"Is your system Part 11 compliant?"**
No. It demonstrates the controls Part 11 asks for (unique users, audit trail, signatures with meaning, re-authentication), but compliance needs a validated system, procedures and secure infrastructure. I'd describe it as "designed with Part 11 intent".

---

## 9. Words to use and avoid

| Use | Avoid |
|---|---|
| "simulated", "virtual FAT", "modelled" | "tested on the machine", "commissioned" |
| "written for CODESYS, not yet compiled" | "runs on a PLC" |
| "designed with Part 11 / Annex 11 intent" | "Part 11 compliant", "validated" |
| "status feedback from the safety system" | "my E-stop function" |
| "logical I/O tags" | anything about wiring, terminals or voltages |

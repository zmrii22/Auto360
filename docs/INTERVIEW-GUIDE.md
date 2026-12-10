# Interview guide: presenting AutoLine 360 · OLF-4

A guide for walking an interviewer through the project in about ten minutes, with honest answers to the questions that usually follow. For how each part maps to a real line, and two-sentence explanations of every concept, see [REAL-LIFE-GUIDE.md](REAL-LIFE-GUIDE.md).

## The one-line pitch

"A browser simulation of a four-head oral liquid filling and capping line: a deterministic PackML controller, an ISA-101-style operator HMI, a GMP batch record with audit trail and e-signatures, 24 virtual FAT scenarios, and a matching IEC 61131-3 ST package that has not yet been compiled on a PLC."

## Ten-minute demo

| Min | Show | Point to make |
|---|---|---|
| 0–1 | Overview, STOPPED, nobody logged in | START is disabled and says why. STOP works without a login. |
| 1–3 | Log in `op1`, create batch OLF-26001 (R-100, 40 bottles), RESET, START | PackML: RESET never starts the machine; START needs an operator, a batch and every permissive. |
| 3–4 | Line page: register table | Each bottle is tracked through seven stations with tare, dose, net weight, torque and vision. |
| 4–5 | Quality page | Net-weight chart against tolerance; Cpk per nozzle; weight control correction per nozzle. |
| 5–6 | Simulation panel: inject Nozzle drift | Weight control corrects the nozzle within a few bottles; if it cannot, ALM-010/011 holds the line. |
| 6–7 | Inject Guard door open | ABORT in the same scan; outputs safe; CLEAR, line clearance, RESET. Bottles in the machine are written off as cleared, so reconciliation still balances. |
| 7–8 | Batch completes; sign PERFORMED as `op1`, RELEASED as `sup1` | Signature needs the password again, is bound to a hash of the record, and the releaser must be a different person. |
| 8–9 | Audit trail: verify chain | Every action, including denied ones, is hash-chained. FAT-19 proves that an edited entry is detected. |
| 9–10 | FAT page: run all | 24/24 PASS, labelled virtual only. Then show `plc/codesys/` and `docs/12-PLC-VALIDATION-STATUS.md`. |

**If they want the PLC or the operator side** (2 minutes each):

- **PLC online page.** Open `PRG_Main` in ST: the value boxes and the highlighted CASE step follow the running line. Click a variable to add it to the watch table. Switch to LD and inject Guard door open: the green-lamp rung drops and the red-lamp rung goes true. Say plainly: "This is a simulated online view. The values come from my TypeScript controller, the ST is not executed, and `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`."
- **Operator page.** Start from STOPPED with no login. The "What to do now" panel walks a new operator through log-in, batch, RESET and START, then through abort recovery with one button per step. The point to make: the screen tells the worker what to do next in plain words, and the controller still decides whether each command is allowed.

## Questions you will be asked

**Has this run on a real PLC?**
No. The ST package mirrors the TypeScript controller block by block, but it has not been compiled. The status is `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`, and `plc/README.md` lists eight known differences and the compile checklist. The next step is to compile it in CODESYS on a machine where that is allowed and run the same 24 scenarios against it.

**Why TypeScript for the controller?**
It runs in the browser with the HMI, so the whole system can be shown from a link and tested in CI. The design keeps PLC discipline: one scan with a fixed order, no wall clock, no random numbers, time passed in by the caller, outputs rebuilt from a safe image every scan. That is what makes the FAT deterministic and replayable.

**Is the E-stop a safety function?**
No. It is a status input from a separate safety system. The controller reacts to it (abort, outputs safe) but the safety function itself must be hard-wired and rated. The project gives no wiring and no safety design.

**Is the batch record Part 11 compliant?**
It demonstrates the intent: unique users, roles, lockout, session timeout, a hash-chained audit trail with reasons for change, signatures with meaning and re-authentication, and a release that needs a different person. It is not a validated system: no GAMP 5 assessment, no IQ/OQ/PQ, demo passwords in the bundle and records that do not survive a reload.

**How does weight control avoid over-correcting?**
Every correction increments the nozzle's generation. A bottle filled before the correction is still weighed but cannot correct again, because its error is already accounted for. Fine corrections average three in-tolerance samples with a deadband; out-of-tolerance bottles correct at once. The correction is clamped to ±6 %, and reaching the clamp holds the line for inspection.

**What happens to bottles in the machine after an abort?**
They are treated as suspect. RESET is refused until line clearance is confirmed, and the sensors must show the machine empty. The tracked bottles are counted as *cleared*, so loaded = good + rejected + cleared + in machine still balances.

**What would you do next?**
1. Compile and test the ST package on a soft PLC.
2. Add FAT scenarios for the ten alarms that have none yet.
3. Build a localhost-only bridge so the same HMI can talk to the soft PLC, with heartbeat supervision.

## Things not to say

- That it is validated, certified, compliant or production-ready.
- That it was tested on a PLC or real hardware.
- That the virtual FAT is a FAT of a machine.

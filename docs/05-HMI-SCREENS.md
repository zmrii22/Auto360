# 05 · HMI screens and interaction matrix

Design basis: ISA-101 high-performance HMI, with the rating-plate visual language described in [`apps/web/PRODUCT.md`](../apps/web/PRODUCT.md).

- Graphite shell and aluminium plates; engraved labels over values in ruled cells; zero radius.
- Colour is reserved for abnormal states and actionable controls. Every state is also given as shape and text, so the screen reads without colour.
- Tabular figures for every value. Full keyboard operation; reduced motion respected.

Screenshots from the E2E run: [`docs/evidence/screenshots/`](evidence/screenshots/).

## 1. Shell

| Region | Content |
|---|---|
| Header | Product name, permanent "SIMULATED" badge, PackML state, mode, batch number, simulated clock, scenario, logged-in user with LOG IN / LOG OUT |
| Left navigation | 13 pages. The Batch entry shows "!" when the batch is COMPLETE or CLOSED and is waiting for a signature. |
| Main area | The selected page |
| Bottom dock | Event trace (state changes, commands, rejections, alarms, rejects, batch events) |
| Toasts | Command rejections with the controller's reason; audit-chain failure |
| Dialogs | Log in, electronic signature (native `<dialog>`, Esc closes) |

### Function keys

| Key | Action |
|---|---|
| F2 | START |
| F3 | STOP |
| F4 | Acknowledge all |
| F5 | RESET, or CLEAR when ABORTED |

Function keys are ignored while a dialog is open.

## 2. Pages

| # | Page | Purpose | Main elements |
|---|---|---|---|
| 1 | Operator | Run the line without training | Plain-language state banner; large "What to do now" step list with one action button for the current step; station strip with pictograms (good / reject / empty per head); alarms in plain words; command and batch panels |
| 2 | Overview | Run the line | 3D cell with layers (labels, I/O, register, guards); command panel; "What to do now" guidance; permissives; batch summary; active alarms. Clicking a component opens its rating plate. |
| 3 | Line | Follow the cycle | Cycle steps WAIT/INDEX/SETTLE/WORK; 7 × 4 shift register with each bottle's tare, dose, net, torque, vision and reject reason; discharge verification; reject reasons |
| 4 | Batch | Batch lifecycle | Create batch (number, recipe, target); end batch with reason; electronic batch record: status, reconciliation, deviations, signatures; sign PERFORMED / RELEASED; export EBR as JSON and CSV |
| 5 | Quality | Process capability | Net-weight chart with tolerance band (one marker shape per head, hollow = rejected); per-nozzle mean, σ, Cpk and correction; OEE; reject Pareto |
| 6 | Maintenance | Mechanical checks | PRODUCTION / MAINTENANCE mode; jog index, nozzle beam, capping head; test each reject pusher; consumables; live I/O |
| 7 | I/O | Diagnostics | Filterable I/O table with live values, meaning and simulated source; CSV export of the dictionary |
| 8 | PLC online | See the program the way a PLC programmer does | Simulated online view in the style of an IEC 61131-3 IDE: device bar (RUN/STOP, MainTask T#20MS, cycle count); POU tree of the 15 ST files; ST editor with live value boxes beside variables and the active CASE step highlighted; ladder (LD) view of seven output rungs with power flow; watch table. Labelled "Simulated online view, not connected to a PLC", `PLC_RUNTIME_VALIDATION=NOT_VERIFIED` |
| 9 | Alarms | Respond to alarms | Active and history lists; action (ABORT/HOLD/SUSPEND/NONE) and latching per row; cause, operator action and recovery steps; acknowledge; UNHOLD / CLEAR / RESET with the reason it is blocked |
| 10 | Audit trail | Review records | Filter by text and outcome (OK / DENIED / FAILED); verify hash chain; CSV export |
| 11 | Settings | Configure | Setpoints with reason and preview; users and unlock; scenarios; save and replay a trace; display preferences, including the test-mode fault panel |
| 12 | FAT | Virtual FAT | Run one or all 24 scenarios; assertions per scenario; JSON and CSV export, labelled virtual-only |
| 13 | Architecture | Explain the design | Layer diagram, PackML state diagram, ST cross-reference, limitations |

### Operator guidance

The "What to do now" panel (Operator page, and the Overview rail) turns the controller state into numbered steps: log in, create a batch, fix the cause of an abort, acknowledge, CLEAR, confirm line clearance, RESET, START, sign the batch. Finished steps are ticked, the current step is marked (`aria-current="step"`) and has the only action button. The panel only sends ordinary commands through `runtime.send()`; the controller still decides whether each one is allowed.

### PLC online view: what the values are

The values in the ST and ladder views come from the simulation snapshot, mapped to ST names in `apps/web/src/plc/monitor.ts`. Each value is marked by source: I/O image, controller variable, or derived (recomputed from the snapshot with the same expression as the ST line it is shown on). The ST is not executed. Each ladder rung cites the ST line it is drawn from (`apps/web/src/plc/ladder.ts`).

## 3. Roles and permissions

Demo accounts (not security): `op1` / `op1234` (Operator), `sup1` / `sup1234` (Supervisor), `adm1` / `adm1234` (Administrator).

| Action | No session | Operator | Supervisor | Administrator |
|---|---|---|---|---|
| STOP | ✔ | ✔ | ✔ | ✔ |
| START, HOLD, UNHOLD, RESET, CLEAR, acknowledge | — | ✔ | ✔ | — |
| Create / end batch, confirm line clearance | — | ✔ | ✔ | — |
| Sign PERFORMED | — | ✔ | ✔ | — |
| Sign RELEASED | — | — | ✔ (not the PERFORMED signer) | — |
| Change setpoint, change mode, jog, test reject | — | — | ✔ | — |
| Unlock user | — | — | — | ✔ |

- Three failed logins lock an account; only an administrator can unlock it.
- A session ends after 15 minutes without activity.
- Every accepted, denied or failed action is written to the audit trail.

## 4. Interaction matrix

| Situation | What the HMI shows | What the operator does |
|---|---|---|
| Fresh load | STOPPED, no user, START disabled with reason | Log in, create a batch, RESET, START |
| Command not allowed | Button disabled with the reason; a forced command gives a toast with the controller's reason and an audit entry | Read the reason |
| SUSPENDED | Amber, "SUSPENDED" with the cause (e.g. infeed starved) | Fix upstream/downstream; the line resumes by itself |
| HELD | Amber, hold alarm with nozzle or cause | Inspect, acknowledge, UNHOLD |
| ABORTED | Red, abort alarm, line clearance pending | Fix, acknowledge, CLEAR, remove bottles, confirm clearance, RESET |
| COMPLETE | Batch "!" badge, reconciliation | Sign PERFORMED; supervisor signs RELEASED |
| Setpoint out of range | ALM-020 and inline error; old value kept | Enter a value inside the shown limits |
| Audit chain broken | Error toast; Audit page shows the first bad entry | Investigate; the record is no longer trustworthy |

## 5. Test mode

The Simulation panel injects plant faults (20 kinds in four groups: Safety, Machine, Product, Upstream / downstream). Each fault shows the alarm and reaction it is expected to cause. Product faults (bad tare, missing cap, slanted cap) are one-shot: armed, then applied to the next bottle. The panel is hidden unless test mode is enabled in Settings and is labelled simulation only.

# 05 · HMI screens and interaction matrix

Design basis: ISA-101 high-performance HMI.
- **Surfaces and controls:** neutral grey surfaces; colour reserved for abnormal states and for actionable controls.
- **Status display:** every status appears as a shape and text, never colour alone.
- **Data typography:** tabular figures for all values.
- **Visual identity:** the rating-plate visual language, with engraved labels over values in ruled cells. Clicking a 3D component opens its rating plate.

Screenshots (captured by the E2E run): `docs/evidence/screenshots/`.

## Shell

| Region | Content |
|---|---|
| Header | `AUTOLINE 360 · SIMULATION MODE`, permanent badge "SIMULATED MACHINE — NOT CONNECTED TO INDUSTRIAL HARDWARE", state, link, sim clock, scenario, "E-stop simulated · not safety-rated" |
| Left rail | 9 screens, with an unacknowledged-alarm count badge |
| Bottom dock | Event trace (filter, follow/freeze) and I/O quick monitor. Hidden on phones |
| Test panel | Fault injection and plant actions. Off by default; Configuration → Test mode. Docks left so the command rail stays usable |

## Screens

| Screen | Purpose | Key controls / data |
|---|---|---|
| Overview | Run the line | 3D cell (camera presets, layers: labels, beams, I/O, tracking, bounds), sim pause/step/speed. Command rail: START, STOP, ACK, RESET, Sim E-stop; permissives, production counts, active alarms. Rating-plate drawer on component click |
| Auto cycle | Follow the sort | Line schematic with live sensors and diverters, tracking FIFO table (slot, class, destination, position, age) |
| Manual | Jog safely | AUTO/MANUAL switch, diverter and conveyor jog with stated denial reasons, action log |
| I/O diagnostics | Find a signal | Filterable, sortable table: tag, value, type, simulated source, last change, forced fault; CSV export |
| Alarms | Recover | Active list (ACK per alarm or all), history, recovery steps, full catalogue |
| Production | Judge output | Shift summary (A, B, reject, yield, throughput, availability, uptime/downtime), cumulative trend with fault shading, bin levels |
| Configuration | Change settings | Speed, target, feed interval, lane capacities, lane-full rule, all with an audit preview of old → new. Scenarios, trace save/load/replay, display preferences |
| FAT runner | Prove behaviour | Run one or all 18 scenarios; per-scenario precondition, steps, expected, actual, assertions, state sequence, evidence ID; CSV/JSON export. Labelled VIRTUAL ONLY |
| Architecture | Explain | State diagram (live state highlighted), tick data flow, Mode A vs Mode B, ST ↔ TS cross-reference, limits |

## Interaction matrix

| Action | Where | Allowed when | If not allowed |
|---|---|---|---|
| START | rail, F2 | IDLE, AUTO, all permissives | Button struck through with the reason (for example "permissives: Guard closed"); controller rejects with a toast |
| STOP | rail, F3 | any | — |
| ACK | rail, F4, Alarms page | an unacknowledged alarm exists | disabled: "nothing to acknowledge" |
| RESET | rail, F5 | FAULT, every latching alarm cleared and acknowledged | disabled with the blocking alarm; controller rejects with a toast |
| Sim E-stop | rail | any | — (note: not safety-rated) |
| Mode switch | Manual, rail | IDLE, no manual motion | rejected with reason |
| Jog | Manual | MANUAL, IDLE, E-stop/guard/air healthy | rejected with reason |
| Apply settings | Configuration | values in range; rule change not while RUNNING/PRECHECK | rejected, ALM-012, old value kept |
| Reset counters | Production | not RUNNING/PRECHECK/STOPPING | rejected with reason |
| Clear line | Test panel | belt at standstill | disabled: "belt moving" |

Disabled controls stay focusable (`aria-disabled`) so keyboard and screen-reader users can find out *why* an action is unavailable.

## Accessibility

- Keyboard: all controls are native buttons, inputs and links. F2–F5 function keys work as on panel HMIs.
- No information is carried by colour alone: severity shapes, state icons, TRUE/FALSE text.
- Reduced motion: follows the OS setting by default; adjustable in Configuration. It disables camera flights and drawer animation; the machine's behaviour is unchanged.
- The event trace is an ARIA `log`; rejections use `role="alert"`.

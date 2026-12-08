# 08 · Risk and safety limits

## What this project is not

- **Not a safety system.** The simulated E-stop and guard door are *status feedback* inputs. A real machine needs hard-wired, rated safety functions designed to ISO 13849-1 / IEC 62061 from a risk assessment to ISO 12100. A software button never replaces a physical emergency stop.
- **Not validated on a PLC.** `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`. The ST sources have not been compiled or run.
- **Not a validated computerised system.** The audit trail, electronic signatures and batch record follow the *intent* of 21 CFR Part 11 and EU GMP Annex 11 for demonstration. There has been no GAMP 5 categorisation, no validation plan, no IQ/OQ/PQ. Demo passwords are published in the README and hashed in the browser; this is not security. A batch record from this demo is not a GMP record.
- **Not connected to anything.** No fieldbus, Modbus, OPC UA or I/O drivers; no device discovery or network scanning. The deployed site is static files with no backend.
- **Not an electrical design.** No terminals, voltages, protective devices or cable specifications are given, and none should be inferred.
- **Not a product design.** Recipes, densities, tolerances and torques are plausible examples, not data for any real product.

## Controls in the software

| Risk | Control |
|---|---|
| Mistaking the demo for a live machine | Permanent "SIMULATED" badge; virtual-only labels on the FAT; scope field in every export |
| Mistaking demo records for GMP records | Batch and audit exports carry the simulation label; this document and the README say the GMP layer is not validated |
| Remote control exposure | No control endpoint exists. Dev and preview servers bind to 127.0.0.1. GitHub Pages serves static files only |
| Bridge added later and exposed | Example map: disabled by default, `bindHost: 127.0.0.1`, no external bind, no auto-scan, command word disabled |
| Overstated test claims | A FAT passes only when every assertion passes; missing tools are reported BLOCKED |
| Unsafe restart in the logic model | RESET never starts; START is edge-triggered; after an abort, CLEAR, line clearance and RESET are all needed (FAT-14, FAT-15) |
| Suspect product released after a fault | Abort with bottles tracked forces line clearance; cleared bottles are written off and appear in reconciliation |
| Fault-injection misuse | Fault panel hidden unless test mode is enabled; labelled simulation only |

## Before any real use (out of scope)

1. Risk assessment and safety concept by qualified people.
2. Electrical design and verification by a qualified engineer.
3. Compile, review and test the PLC program on the target platform.
4. Validate the computerised system (GAMP 5 approach), including user management, time synchronisation, backup, and audit-trail review.
5. Commission I/O with actuators isolated until each function has been verified.
6. Run the FAT on the real machine, then the SAT ([07-SAT-CHECKLIST.md](07-SAT-CHECKLIST.md)), with documented sign-off.

# 08 · Risk and safety limits

## What this project is not

- **Not a safety system.** The simulated E-stop and guard are *status feedback* inputs. A real machine needs hard-wired, rated safety functions designed to ISO 13849-1 / IEC 62061 from a risk assessment (ISO 12100). An HMI software button never replaces a physical emergency stop.
- **Not validated on a PLC.** `PLC_RUNTIME_VALIDATION=NOT_VERIFIED`. The ST sources are uncompiled.
- **Not connected to anything.** No fieldbus, no Modbus, no OPC UA, no I/O drivers, no device discovery or network scanning. The static site has no backend.
- **Not an electrical design.** No terminal assignments, voltages, protective devices or cable specifications are given, and none should be inferred.

## Controls in the software

| Risk | Control |
|---|---|
| Mistaking the demo for a live machine | Permanent header badge; "SIMULATED" in title, log start and exports; virtual-only labels on the FAT |
| Remote control exposure | No control endpoint exists. Dev/preview servers bind to 127.0.0.1. GitHub Pages serves static files only |
| Bridge added later and exposed | Example map: `bridgeEnabledByDefault: false`, `bindHost: 127.0.0.1`, `allowExternalBind: false`, `autoScan: false`, commands disabled |
| Overstated test claims | A FAT passes only when every assertion passes; scope field on every result; missing tools reported as BLOCKED |
| Unsafe restart in the logic model | RESET never starts; START edge only; held START swallowed after reset (FAT-14, FAT-15) |
| Fault-injection misuse | Test panel hidden by default, labelled "simulation only" |

## Before any real-hardware use (out of scope)

1. Risk assessment and safety concept by qualified people.
2. Electrical design and verification by a qualified engineer.
3. Compile, review and test the PLC program on the target platform.
4. Commission I/O with actuators mechanically or electrically isolated until each function has been verified.
5. Run the FAT, then the SAT, with documented sign-off.

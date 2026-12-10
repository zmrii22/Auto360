# Implementation status

Updated 2026-12-08, after the OLF-4 oral liquid line rebuild. **DONE** means implemented *and* verified by the evidence shown. **BLOCKED** means a required tool is unavailable on this machine.

| Milestone / deliverable | Status | Evidence |
|---|---|---|
| M0 Tool audit, scaffolding, no-admin setup | DONE | Node 22.23 + npm 10.9 user install; npm workspaces |
| M1 Deterministic PackML controller, I/O, fault model | DONE | 94/94 Vitest (`npm test`) |
| M2 3D monoblock + plant driven only by controller outputs | DONE | `Plant.actuate(outputs)`; E2E "full batch" |
| M3 HMI screens, trace recorder, abort / clearance / recovery UX | DONE | E2E: 13 screens render with no console errors; guard door abort → refused CLEAR → clearance → IDLE |
| M3b GMP layer: login, roles, audit trail, batch record, e-signatures | DONE (demonstration) | Vitest (SHA-256 vectors, chain, lockout, redaction); E2E TC-05, TC-12, TC-13 and the full-batch release |
| M4 FAT runner, CI | DONE | `npm run fat:report` 24/24 (virtual); `.github/workflows/ci.yml` |
| M5 ST source + interface mapping | DONE (source only) | `plc/codesys/*.st` (15 files), `plc/README.md` cross-reference and known differences |
| M5 ST compilation | **BLOCKED** | No CODESYS/TwinCAT/OpenPLC (admin install required) |
| M6 Docs, static deploy config | DONE | `docs/`, `deploy-pages.yml` |
| M8 Operator guidance page and simulated PLC online view (ST + ladder) | DONE, deployed (eec0432) | E2E TC-17…TC-21; `npm run test:e2e` 28/28 and `npm run test:live` 33/33 on 2026-12-10 |
| M6 Published site updated to OLF-4 | DONE | Commit 6568940 deployed by GitHub Actions; `npm run test:live` 28/28 passed against https://zmrii22.github.io/Auto360/ |
| M6 Accessibility review | PARTIAL | Keyboard, native modal dialogs, shape + text status, reduced motion, aria-disabled reasons; no formal screen-reader audit |
| M7 PLC runtime integration | **BLOCKED / NOT STARTED** | No runtime; optional |
| Modbus / OPC UA gateway | NOT BUILT | Example map only (disabled, loopback) |
| TS vs ST trace parity | **BLOCKED** | Needs a compiled runtime |
| GMP validation (GAMP 5, Part 11) | NOT IN SCOPE | Demonstration only |
| 45–60 FPS | NOT MEASURED | Only headless E2E runs; no frame-rate profiling done |

```
PLC_RUNTIME_VALIDATION=NOT_VERIFIED
```

# Implementation status

Updated 2026-12-08. **DONE** means implemented *and* verified by the evidence shown. **BLOCKED** means a required tool is unavailable on this machine.

| Milestone / deliverable | Status | Evidence |
|---|---|---|
| M0 Tool audit, scaffolding, no-admin setup | DONE | Node 22.23 + npm 10.9 user install; npm workspaces |
| M1 Deterministic TS controller, I/O, fault model | DONE | 94/94 Vitest (`npm test`) |
| M2 3D cell + mechanics driven only by controller outputs | DONE | `Plant.actuate(outputs)`; E2E "START runs the line" |
| M3 HMI screens, trace recorder, fault/reset UX | DONE | E2E: 9 screens render with no console errors; fault → refused reset → recovery |
| M4 FAT runner, CI | DONE | `npm run fat:report` 18/18 (virtual); `.github/workflows/ci.yml` |
| M5 ST source + interface mapping | DONE (source only) | `plc/codesys/*.st`, `plc/README.md` cross-reference |
| M5 ST compilation | **BLOCKED** | No CODESYS/TwinCAT/OpenPLC (admin install required) |
| M6 Docs, static deploy config | DONE | `docs/`, `deploy-pages.yml`; the site itself is not yet published (needs a GitHub repo) |
| M6 Accessibility review | PARTIAL | Keyboard, shape+text status, reduced motion, aria-disabled reasons; no formal screen-reader audit |
| M7 PLC runtime integration | **BLOCKED / NOT STARTED** | No runtime; optional |
| FR-025 Modbus gateway | NOT BUILT | Example map only (disabled, loopback) |
| FR-026 TS vs ST trace parity | **BLOCKED** | Needs a compiled runtime |
| FR-027 Servo demonstrator | NOT BUILT | Optional |
| NFR-003 45–60 FPS | NOT MEASURED | Only headless E2E runs; no frame-rate profiling done |

```
PLC_RUNTIME_VALIDATION=NOT_VERIFIED
```

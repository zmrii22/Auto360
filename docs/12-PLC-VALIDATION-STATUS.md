# 12 · PLC compilation and runtime validation status

```
PLC_RUNTIME_VALIDATION=NOT_VERIFIED
```

| Item | Status | Evidence |
|---|---|---|
| ST sources written for the OLF-4 line (`plc/codesys/*.st`, 15 files) | DONE | files in repo |
| Compiled in CODESYS V3.5 | **NOT VERIFIED** | No CODESYS installed. It needs administrator installation, which this machine does not permit |
| Compiled in TwinCAT 3 | **NOT VERIFIED** | Not installed (admin required) |
| Compiled in OpenPLC Editor | **NOT VERIFIED** | Not attempted; porting notes in `plc/openplc/README.md` |
| Run on a PLC runtime / SoftPLC | **NOT VERIFIED** | No runtime available |
| FAT scenarios executed on PLC | **NOT VERIFIED** | Only the TS simulator has been tested (24/24 virtual) |
| TS vs ST trace parity (FR-026) | **BLOCKED** | Needs a compiled runtime |
| Connected to hardware | **NO** | Never. Out of scope |
| GMP layer (audit trail, e-signatures) validated (GAMP 5 / Part 11) | **NO** | Demonstration only; not a validated computerised system |

## To change this status, record

1. Engineering environment, exact version and target device/runtime.
2. Full compiler output (errors and warnings) and the project archive hash.
3. Runtime logs for each FAT scenario executed, with state sequences.
4. A comparison with `docs/evidence/fat/olf4_fat_report.json`, listing every deviation.
5. Reviewer name, date and sign-off.
6. Deviations from the sources in this repo (see `plc/README.md` → compile checklist).

Until every item above has evidence, the status stays **NOT VERIFIED**. A passing TypeScript test suite does not count as PLC validation.

# Standards alignment note

This note shows how project practices **relate to** standards and guidance common in pharmaceutical packaging automation. It is **not** a certification, a compliance statement or an audit result. Nothing here has been assessed by a third party.

## Machine and control

| Standard | What it covers | How the project relates |
|---|---|---|
| ISA-88 | Batch control: recipes, procedures, equipment | Recipes are master data selected at batch creation and not editable from the HMI; the batch is the unit of production and records |
| ISA-TR88.00.02 (PackML) | Machine states and modes | The 15-state model and PRODUCTION/MAINTENANCE modes; state numbers match `E_PackMLState` |
| IEC 61131-3 | PLC programming languages | The ST package uses function blocks, enums, structs and global variable lists in the CODESYS V3.5 dialect (uncompiled) |
| ISA-18.2 | Alarm management | Every alarm has a cause, response and recovery; acknowledge and reset are separate; latching is explicit; actions map to PackML reactions |
| ISA-101 | HMI design | Neutral surfaces, colour reserved for abnormal states, status by shape and text, consistent navigation |
| ISO 12100, ISO 13849-1, IEC 62061 | Machine safety | **Out of scope.** E-stop and guard are status feedback only (see [08-RISK-AND-SAFETY-LIMITS.md](08-RISK-AND-SAFETY-LIMITS.md)) |

## GMP and computerised systems

| Rule / guidance | Intent | Demonstrated in the project | Missing for real use |
|---|---|---|---|
| 21 CFR Part 11 | Electronic records and signatures | Unique users and roles; lockout after 3 failures; session timeout; hash-chained audit trail with old/new value and reason; signatures with meaning, re-authentication and record hash | Validation; secure identity management; time synchronisation; durable, protected storage; procedural controls |
| EU GMP Annex 11 | Computerised systems | Audit trail review page; data integrity check; release only by a different, authorised person | Risk-based validation; supplier assessment; backup and archiving; periodic review |
| GAMP 5 | Risk-based validation approach | URS with traceability to test scenarios; evidence IDs; deterministic, repeatable tests | Category assessment; validation plan; IQ/OQ/PQ on the real system |
| ALCOA+ | Data integrity | Attributable (user on every entry), contemporaneous (simulated clock), original (hash chain), complete (denied actions recorded) | Enduring and available records (the demo forgets everything on reload) |

## Quality management (ISO 9001)

| Clause theme | Practice in this project |
|---|---|
| 7.5 Documented information | Numbered documents under version control; I/O and alarm lists generated from a single source |
| 8.3 Design and development | URS traced to implementation and to FAT scenarios; defects found and fixed are recorded in the programming report |
| 8.5.2 Identification and traceability | Evidence ID per FAT result derived from the trace hash; seeded, replayable runs |
| 8.7 Nonconforming outputs | A test passes only on full assertion success; missing tools reported BLOCKED |

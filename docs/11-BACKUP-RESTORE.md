# 11 · Backup and restore procedure (quarterly)

## What to back up

| Item | Where | How |
|---|---|---|
| Source repository | Git remote (GitHub) | Pushed on every change. Quarterly: tag `backup-YYYY-Qn` and download the source archive |
| Lockfile | `package-lock.json` | Committed; reproduces the exact dependency versions |
| FAT evidence | `docs/evidence/fat/olf4_fat_report.json`, `olf4_fat_results.csv` | Committed after each `npm run fat:report`; CI also uploads them as an artifact |
| Screenshots | `docs/evidence/screenshots/` | Refreshed by the E2E run and committed |
| Traces of interest | Settings → Trace → Save (`olf4_trace_*.json`) | Store with the tag, named `<date>-<scenario>.trace.json` |
| Batch records and audit exports | Batch → Export record; Audit trail → Export CSV | Demonstration files only (scope `SIMULATION_DEMO_NOT_A_GMP_RECORD`). Keep them with the trace of the same run if needed for a review |
| PLC project (future) | CODESYS `.project` archive | Export the project archive including libraries; record the IDE and compiler version |

In the demo nothing persists across a page reload except display preferences, so batch records and the audit trail exist only in exported files. A real system would keep them in a protected, backed-up database with retention defined by the quality system.

## Quarterly procedure

1. `git pull`, then `npm ci` and `npm run verify`. Record the result.
2. `npm run fat:report`. Commit `docs/evidence/fat/` if it changed.
3. `git tag backup-2027-Q1` and push the tag (use the current quarter).
4. Download the tag's source archive and store it on a second medium.
5. Record the date, tag, verify result and FAT summary in the table below.

## Restore test

1. Fresh clone of the tag on a clean user profile (no admin rights needed).
2. `npm ci`, `npm run verify`, `npm run fat:report`.
3. Compare the FAT summary and evidence IDs with the record. The same code must give the same evidence IDs (determinism, NFR-01).
4. Load a saved trace in Settings → Trace. The replay hash must equal the recorded one.
5. Open the Audit trail page and verify the chain.

| Date | Tag | Verify | FAT | Restore tested by |
|---|---|---|---|---|
| — | — | — | — | — |

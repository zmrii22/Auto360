# 11 · Backup and restore procedure (quarterly)

## What to back up

| Item | Where | How |
|---|---|---|
| Source repository | Git remote (GitHub) | Pushed on every change. Quarterly: tag `backup-YYYY-Qn` and download the source archive |
| Lockfile | `package-lock.json` | Committed; reproduces exact dependency versions |
| FAT evidence | `docs/evidence/` | Committed after each `npm run fat:report`; CI also uploads it as an artifact (14 days) |
| Traces of interest | Configuration → Save trace (`.json`) | Store with the tag, named `<date>-<scenario>.trace.json` |
| PLC project (future) | CODESYS `.project` / TwinCAT solution archive | Export the project archive including libraries; record the IDE version |

## Quarterly procedure

1. `git pull`, then `npm ci` and `npm run verify`. Record the result.
2. `npm run fat:report`. Commit `docs/evidence/fat/` if it changed.
3. `git tag backup-2027-Q1 && git push --tags` (use the current quarter).
4. Download the tag's source archive and store it on a second medium.
5. Record the date, tag, verify result and FAT summary in the table below.

## Restore test

1. Fresh clone of the tag on a clean user profile (no admin rights needed).
2. `npm ci && npm run verify && npm run fat:report`.
3. Compare the FAT summary and evidence IDs with the backup record. Same code must give the same evidence IDs (determinism, NFR-001).
4. Load a saved trace on Configuration → Load trace. The replay hash must equal the recorded one.

| Date | Tag | Verify | FAT | Restore tested by |
|---|---|---|---|---|
| — | — | — | — | — |

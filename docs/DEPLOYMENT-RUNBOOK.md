# Deployment runbook: static demo on GitHub Pages

The demo is static files (HTML, JS, CSS, fonts). There is no server, database, credentials store or control endpoint. Demo accounts and their passwords live in the client bundle by design; they protect nothing.

## One-time setup

1. Push the repository to GitHub on `main`.
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The `Deploy static demo to GitHub Pages` workflow ([`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml)) runs typecheck, unit tests and build, then publishes `apps/web/dist`.
4. The site appears at `https://<owner>.github.io/<repo>/`. Vite uses `base: './'`, so the site works under that sub-path, and routing uses `#/` hashes, so deep links need no server rewrites.

## Every release

1. `npm run verify` locally (typecheck, lint, unit tests, build).
2. `npm run test:e2e` (uses the installed Microsoft Edge through Playwright `channel: msedge`; no browser download, no admin rights).
3. `npm run fat:report` and commit `docs/evidence/fat/` if it changed.
4. `npm run plc:export` and commit `plc/` if the I/O or alarm lists changed.
5. Push to `main` (only after the person responsible approves). CI ([`ci.yml`](../.github/workflows/ci.yml)) re-runs everything, including E2E on Chromium, and uploads the evidence.
6. After the deploy, run the live checks: `npm run test:live` (see [`tests/live/`](../tests/live/)).

## Check after deploy

- The header shows the SIMULATED badge.
- The page loads in STOPPED with nobody logged in; START is disabled and says why.
- Log in as `op1`, create a batch (R-100, target 40), RESET, START: the line reaches EXECUTE and the good count rises.
- The batch completes; `op1` signs PERFORMED, `sup1` signs RELEASED.
- FAT page → Run all → 24/24 PASS, labelled VIRTUAL ONLY.
- The browser network tab shows only static asset requests.

## Local preview without GitHub

```
npm ci
npm run build
npm run preview      # http://127.0.0.1:4173 (loopback only)
```

## Never

- Deploy a bridge, Modbus gateway or any endpoint that can command equipment.
- Remove the SIMULATED badge, the virtual-only FAT labels or the "not a GMP record" scope on exports.
- Put real user names or real passwords in the demo accounts.

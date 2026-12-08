# Deployment runbook: static demo on GitHub Pages

The demo is static files (HTML, JS, CSS, fonts). There is no server, database, credentials or control endpoint.

## One-time setup

1. Create a GitHub repository and push this project to `main`:
   ```
   git init
   git add .
   git commit -m "AutoLine 360 initial implementation"
   git branch -M main
   git remote add origin https://github.com/<you>/<repo>.git
   git push -u origin main
   ```
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The `Deploy static demo to GitHub Pages` workflow (`.github/workflows/deploy-pages.yml`) runs typecheck, tests and build, then publishes `apps/web/dist`.
4. The site appears at `https://<you>.github.io/<repo>/`. Vite is configured with `base: './'`, so it works under that sub-path, and routing uses `#/` hashes, so deep links need no server rewrites.

## Every release

1. `npm run verify` locally (typecheck, lint, unit tests, build).
2. `npm run test:e2e` (needs Microsoft Edge; uses the installed browser, no download).
3. `npm run fat:report` and commit `docs/evidence/fat/` if it changed.
4. Push to `main`. CI (`ci.yml`) re-runs everything, including E2E on Chromium, and uploads evidence.

## Check after deploy

- The header shows "SIMULATED MACHINE — NOT CONNECTED TO INDUSTRIAL HARDWARE".
- Press START: products flow and counts rise only when products reach the bins.
- FAT runner → Run all 18 → 18/18 PASS, labelled VIRTUAL ONLY.
- The browser dev tools network tab shows only static asset requests.

## Local preview without GitHub

```
npm ci
npm run build
npm run preview      # http://127.0.0.1:4173 (loopback only)
```

## Never

- Deploy a bridge, Modbus gateway or any endpoint that can command equipment.
- Remove the simulation badge or the virtual-only FAT labels.

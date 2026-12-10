# CLAUDE.md: working on AutoLine 360

## Ground rules (non-negotiable)

- Simulation only. Never add code that talks to real devices, scans networks or exposes a control endpoint. Any future bridge must be disabled by default and bound to 127.0.0.1.
- Never claim PLC validation. `PLC_RUNTIME_VALIDATION=NOT_VERIFIED` until real compiler and runtime evidence exists (`docs/12-PLC-VALIDATION-STATUS.md`).
- A FAT scenario is PASS only when every assertion passed. If a tool is missing, mark it BLOCKED.
- No electrical wiring instructions. E-stop and guard are status feedback, not safety functions.
- The build machine has no admin rights: no Docker, WSL, global installs or services.

## Architecture

The machine is OLF-4, a simulated four-head oral liquid filling and capping line (7 station groups, PackML, batch/GMP layer). Do not use real manufacturers' product names or branding.

- `packages/contracts`: types and catalogues only. **This is the single source** for I/O, alarms (22), recipes, setpoints, layout, commands and GMP types; `plc/*.csv|json` and `plc/modbus-map.example.json` are generated from it with `npm run plc:export`.
- `packages/controller`: `VirtualController.scan()` is one PLC scan with a fixed order (see `docs/03-SEQUENCE.md`). It must stay deterministic: no `Date`, no `Math.random`, and time always comes from the caller.
- `packages/mechanics`: the plant. It only reacts to the controller's output image, and its randomness comes from the seeded RNG.
- `packages/simulation`: wires plant and controller at a fixed 20 ms tick; trace, hash, replay, scenarios, 24 FAT scenarios. `gmp.ts` is the GMP layer in front of the controller: users/roles, session, audit chain, batch record, e-signatures. It is a demonstration, never described as validated.
- `apps/web`: React HMI, 13 pages (including Operator, with plain-language guidance, and PLC online, a simulated IDE-style view of the ST whose values come from the snapshot via `src/plc/monitor.ts`; it never executes ST). It reads snapshots and sends commands through `runtime.send()` only. UI code never computes controller outputs.
- `plc/codesys`: ST mirror of the controller (`FB_PackMLState`, `FB_IndexServo`, `FB_FillStation`, `FB_CapStation`, `FB_CheckWeigher`, `FB_ShiftRegister`, `FB_RejectVerify`, `FB_AlarmManager`, `PRG_Main`). When you change controller logic, update the matching ST block and `plc/README.md` (known differences).

## Commands

```
npm run dev | build | preview
npm run typecheck | lint | test | test:e2e
npm run fat | fat:report | plc:export | verify
```

Packages are consumed as TypeScript source (`exports: ./src/index.ts`); imports use `.ts` extensions. Scripts run with `node --experimental-transform-types`.

## Windows notes

PowerShell 5.1 `Get-Content` reads UTF-8 files as ANSI. To rewrite files, use `[IO.File]::ReadAllText` / `WriteAllText` with UTF-8, or the editor tools, to avoid double encoding (·, —, ×).

## Design

The HMI follows `apps/web/PRODUCT.md` and the rating-plate direction: graphite shell, aluminium plates, engraved labels, zero radius, and colour reserved for state and actionable controls. Every state must be readable without colour (shape + text).

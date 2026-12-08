# 09 · Communications

## Mode A (implemented)

The HMI, 3D scene and controller run in one browser tab. The "link" is an in-process call. Even so, the controller supervises a heartbeat, so ALM-009 and the fail-safe behaviour can be tested (FAT-13): when the link drops, the plant receives safe outputs and the controller trips on stale heartbeat.

There is no network traffic. The deployed site is static files.

## Mode B (not built)

A future bridge would map the PLC's I/O image to the HMI. [`plc/modbus-map.example.json`](../plc/modbus-map.example.json) shows the intended shape:

- **Default posture:** disabled, `127.0.0.1` only, no auto-scan, commands disabled.
- **Addressing:** zero-based PDU offsets stated explicitly; vendor notation (1-based, 4xxxx) is converted in the adapter, never in domain logic.
- **Data types:** 32-bit values use two registers, with word order stated per entry.
- **Ownership:** outputs are read-only status; commands are one-scan pulse bits in a command word.
- **Heartbeat:** the bridge writes a counter at least every 500 ms; the PLC trips after 1 s without change.

Planned endpoints from spec §12.3 (`/health`, `/v1/io`, `/v1/events`, `/v1/commands`, `/v1/mapping`, `/v1/trace/export`) are **not implemented**.

## Vendor validation checklist (for when a bridge is attempted)

| # | Item | Status |
|---|---|---|
| 1 | Device/runtime and firmware recorded | NOT STARTED |
| 2 | Address notation converted and verified point by point | NOT STARTED |
| 3 | Word and byte order verified with a known REAL and DINT value | NOT STARTED |
| 4 | Unit ID confirmed | NOT STARTED |
| 5 | Heartbeat loss tested (bridge stopped, cable pulled) | NOT STARTED |
| 6 | Bridge bound to loopback or an isolated segment; port scan shows no exposure | NOT STARTED |
| 7 | Command path tested with outputs isolated | NOT STARTED |
| 8 | Reviewed by a controls engineer | NOT STARTED |

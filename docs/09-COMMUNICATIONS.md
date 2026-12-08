# 09 · Communications

## Mode A: in-browser (implemented)

The HMI, 3D scene, GMP layer, controller and plant all run in one browser tab. The "link" between HMI and controller is an in-process call through `runtime.send()`; UI code never computes controller outputs. There is no network traffic beyond loading the static site.

In this mode the GMP layer sits in front of the controller: it checks the session and role, writes the audit entry, and only then passes the command on. The controller itself only knows whether an HMI session is active (`xSessionActive` in the ST mirror).

## Mode B: PLC behind a bridge (not built)

A real installation would split the layers:

```
 Operator ─► HMI / SCADA ─► (login, roles, audit trail, e-signatures, EBR)
                    │
              bridge (localhost or isolated segment)
                    │
                   PLC  ─► I/O, drives, pumps, load cells, vision
```

[`plc/modbus-map.example.json`](../plc/modbus-map.example.json) shows the intended shape of the PLC side. It is generated from the I/O dictionary and has never been tested against a device.

| Property | Value |
|---|---|
| Default posture | `bridgeEnabledByDefault: false`, `bindHost: 127.0.0.1`, `allowExternalBind: false`, `autoScan: false`, `commandsEnabledByDefault: false` |
| Addressing | Zero-based PDU offsets. Vendor notation (1-based, 0xxxx/1xxxx/3xxxx/4xxxx) is converted in the adapter and recorded, never in domain logic |
| Discrete inputs | 36 (all DI tags) |
| Coils | 19 DO tags, **read only**: outputs belong to the controller |
| Input registers | 25 entries: 13 AI and 4 AO readbacks as 32-bit REAL pairs, then state, mode, cycle step, first abort alarm, loaded/good/rejected counters and bottles in machine |
| Holding registers | A bridge heartbeat and one command word with one-scan pulse bits, disabled by default |
| 32-bit values | Two registers; word order stated per entry and confirmed per device |

Rules a bridge must keep:

1. Login, roles, signatures and the audit trail live in the HMI/SCADA layer. A remote client must not be able to bypass them; `xSessionActive` is written only by that layer.
2. Commands go through the single command word; there are no writes to coils.
3. If the heartbeat stops changing, the PLC treats the HMI session as lost. (The heartbeat register exists in the example map; the supervision logic is **not** implemented in the controller or the ST package.)

## Vendor validation checklist (for when a bridge is attempted)

| # | Item | Status |
|---|---|---|
| 1 | Device, runtime and firmware recorded | NOT STARTED |
| 2 | Address notation converted and verified point by point | NOT STARTED |
| 3 | Word and byte order verified with a known REAL and DINT value | NOT STARTED |
| 4 | Unit ID confirmed | NOT STARTED |
| 5 | Heartbeat supervision implemented and loss tested | NOT STARTED |
| 6 | Bridge bound to loopback or an isolated segment; port scan shows no exposure | NOT STARTED |
| 7 | Command path tested with outputs isolated | NOT STARTED |
| 8 | Audit trail records every command that arrives through the bridge | NOT STARTED |
| 9 | Reviewed by a controls engineer | NOT STARTED |

# ISO 9001 / ISO 14001 alignment note

This note shows how project practices **relate to** the two standards. It is **not** a certification claim, an audit result or a conformity statement.

## ISO 9001 (quality management): related practices

| Clause theme | Practice in this project |
|---|---|
| 7.5 Documented information | Numbered engineering documents under version control; generated I/O and alarm lists from a single source |
| 8.3 Design and development | Requirements (SRS) traced to implementation and verification; design reviews recorded as defects found and fixed |
| 8.5.2 Identification and traceability | Evidence IDs per FAT result, derived from the trace hash; seeded, replayable runs |
| 8.6 Release of products | Release only after `npm run verify`, E2E and the FAT report; CI enforces this |
| 8.7 Nonconforming outputs | A test passes only on full assertion success; missing tools reported as BLOCKED, never as PASS |
| 10.2 Corrective action | Programming report lists defects, causes and fixes |

## ISO 14001 (environmental management): where a real cell would connect

| Theme | Possible use (not implemented) |
|---|---|
| Waste | Reject-rate trend (the Production screen already shows yield and reject count) as an input to scrap-reduction targets |
| Energy | Drive running time vs idle time (uptime/downtime is tracked) to identify idle-running losses |
| Monitoring and measurement | Exported counters and traces as records for environmental KPIs |

Any real environmental claim would need measured data from real equipment.

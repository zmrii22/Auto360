# Interview demonstration guide (5–7 minutes)

Before the call: open the deployed demo (or `npm run preview`), turn on **Configuration → Test mode**, then reload so the line starts in IDLE.

| Time | Do | Say |
|---|---|---|
| 0:00 | Overview, point at the header badge | "AutoLine 360 is a simulated sorting cell. My laptop has no admin rights, so it is all browser-side: a deterministic TypeScript controller that scans every 20 ms, a plant model, and an ISA-101-style HMI. Nothing connects to hardware." |
| 0:30 | Click the classify photoeye in 3D → rating plate | "Every component carries its tag, live signals, related alarms and its ST block. The 3D view and the HMI read the same controller snapshot." |
| 1:15 | START (F2). Watch PRECHECK → RUNNING | "START is edge-triggered and only accepted from IDLE with permissives. Precheck holds 600 ms of stable conditions before running." |
| 1:45 | Auto cycle screen: tracking table | "The controller never knows product IDs. It builds its own FIFO from the entry photoeye and encoder, fires diverters on position, and only counts on an exit-sensor confirmation, debounced 150 ms." |
| 2:45 | Overview, test panel → Inject drive fault | "Drive fault: ALM-003 trips to FAULT, motion off, red lamp, buzzer. RESET is disabled and says why." |
| 3:30 | Clear fault → ACK (F4) → RESET (F5) | "Acknowledge and reset are separate. Reset returns to IDLE, never to RUNNING. A held START is ignored until pressed again." |
| 4:15 | Architecture screen → cross-reference table; open `plc/codesys/FB_MachineSequence.st` | "Each TS block has a Structured Text counterpart. They are **not compiled**: I had no PLC toolchain, so the status says NOT_VERIFIED, and I list six differences I found between them." |
| 5:00 | FAT runner → Run all 18 → open FAT-06 | "Eighteen virtual FAT scenarios with assertions, seeds, state sequences and evidence IDs. A scenario passes only if every assertion passes. FAT-06 sorts 100 seeded items and matches ground truth exactly. These are virtual, not a real FAT." |
| 6:00 | Configuration → Save trace, Load trace | "Runs are deterministic: same seed and commands give the same logical hash, so any fault can be replayed exactly." |

## Likely questions

- **Why not a real PLC?** No admin rights to install CODESYS or TwinCAT. Next step: compile on an authorised machine and compare traces with the TS model.
- **Is the E-stop safe?** No. It models status feedback from a separate safety system. A real one is hard-wired and rated (ISO 13849-1).
- **How do you stop double counts?** Counting happens only on exit-sensor edges that match a tracked slot. Chatter within 150 ms is suppressed, and unmatched edges raise ALM-014 instead of counting.
- **What happens to tracking after a jam?** Jam, stuck entry sensor, diverter fault and missed exit invalidate tracking. The FIFO is purged on reset, and the purged count is reported.

## Resume line (accurate as built)

> Built AutoLine 360, a browser-based conveyor sorting simulator: a deterministic TypeScript virtual controller (20 ms scan, encoder FIFO tracking, ISA-18.2-style alarms), an interactive React Three Fiber HMI, 18 automated virtual FAT scenarios, and an uncompiled IEC 61131-3 Structured Text package cross-referenced to the tested logic.

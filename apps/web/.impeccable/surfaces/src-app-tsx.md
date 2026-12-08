---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: []
---

# Surface: AutoLine 360 operator HMI (apps/web)

Scope: whole app shell + 9 pages. Mode: Operate. Build path: code-led.
Audience/job: operators and maintenance technicians run, diagnose and recover a simulated sorting cell; FAT witnesses run scenarios and export evidence.
Constraints: SIMULATION badge always visible; non-color state cues; reduced motion; keyboard reachable; GitHub Pages static.

## Direction contract

THESIS: The HMI reads like the machine's own engraved rating plates: every tag is a labelled field, every state a printed mark. It refuses the dark neon SCADA dashboard and the rounded-card SaaS grid.
OWN-WORLD: Graphite shell rail and header; light brushed-aluminium work surfaces (cool grey ground, near-white plates); engraved small-caps labels over tabular values in ruled 1px cells; zero radius; one action blue on actionable controls only; green/amber/red reserved for machine state, always with glyph + word; severity on a fixed shape ramp (diamond critical, triangle high, square medium, circle warning).
STORY: The operator sees state, permissives and counts at a glance, starts and stops with confidence, sees exactly why a fault happened and walks the recovery steps; nothing restarts on its own.
FIRST VIEWPORT: Header bar (title, SIMULATION badge, link status, sim clock, E-stop note). Narrow left nav rail. The 3D cell fills ~70% centre. A right rail of plates holds the state block, command group (START, STOP, RESET separated, ACK), permissives, counters and active alarms. A bottom dock holds the event trace and I/O quick monitor.
FORM: Rating-plate world, grounded candidate 4 of 7. seed:e874e21cd7cddeee. Raises: centre-rail zero-radius, struck-through disabled states; warm-app action colour discipline; star-atlas fixed severity ramp; datamatics tabular numerics.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

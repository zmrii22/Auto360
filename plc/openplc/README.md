# OpenPLC porting notes

**Status: NOT ATTEMPTED. Nothing compiled.**

The sources in `../codesys/` use CODESYS extensions that OpenPLC Editor (MatIEC-based) may reject. Expect to change:

- **Pragmas.** Remove `{attribute 'qualified_only'}` and `{attribute 'strict'}`. Enum values are then referenced without the type prefix, so `E_MachineState.ST_IDLE` becomes `ST_IDLE`.
- **I/O placeholders.** Replace `AT %I*` / `%Q*` with located addresses (`%IX0.0`, `%QX0.0`, `%IW0`…) from the target's I/O map, or move the I/O into a program with located variables. OpenPLC uses its own address table per board.
- **Array initialisers.** OpenPLC may not support structure literals inside array initialisers. Initialise `aDef` in an `IF NOT xInit THEN … END_IF` block instead.
- **Typed enums.** `) USINT;` base types on enums may not be supported. Drop the base type.
- **`TIME` arithmetic** and `TIME_TO_UDINT` / `REAL_TO_TIME`. Check availability; use `TON` instances or `DINT` millisecond counters where needed.
- **Persistent variables.** Replace `VAR_GLOBAL PERSISTENT` with `VAR_GLOBAL RETAIN`.

Record every change and its reason in `docs/12-PLC-VALIDATION-STATUS.md` when this port is attempted.

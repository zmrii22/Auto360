# TwinCAT 3 integration notes

**Status: NOT ATTEMPTED. Nothing compiled.** TwinCAT 3 XAE/XAR needs administrator installation, which this build machine does not allow.

TwinCAT 3 PLC is CODESYS-derived, so most of `../codesys/` should carry over. Check:

- **Import.** Create DUTs, GVLs and POUs in the PLC project. TwinCAT stores them as `.TcDUT` / `.TcGVL` / `.TcPOU` XML, so paste the declaration and implementation parts separately.
- **I/O.** `AT %I*` / `%Q*` are valid in TwinCAT and are linked to EtherCAT terminals in the System Manager. Terminal selection and linking is hardware design and is **out of scope** here.
- **Task.** Create a 20 ms PlcTask, or set `tScanCycle` to the real cycle time.
- **Safety.** TwinSAFE or other safety logic must be designed separately by qualified people. Never route E-stop or guard functions through this standard PLC program.
- **ADS / bridge.** Any ADS or Modbus link to the browser HMI must stay on loopback and be disabled by default (see `../modbus-map.example.json`).

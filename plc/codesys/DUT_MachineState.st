(* =====================================================================
   AutoLine 360 - DUT_MachineState
   IEC 61131-3 Structured Text, CODESYS V3 dialect.
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Educational simulation logic. Not a safety controller.
   Mirrors: packages/contracts/src/snapshot.ts (MachineState, MachineMode)
   ===================================================================== *)

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_MachineState :
(
    ST_IDLE     := 0,   (* stopped, outputs safe, waiting for START edge *)
    ST_PRECHECK := 1,   (* pre-start checks must be stable for tPrecheckMin *)
    ST_RUNNING  := 2,   (* belt, feeder and sorting active *)
    ST_STOPPING := 3,   (* controlled stop: zero reference until standstill *)
    ST_FAULT    := 4    (* latched; needs cause cleared + ACK + RESET; never auto-restarts *)
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_MachineMode :
(
    MODE_AUTO   := 0,
    MODE_MANUAL := 1    (* jog only; IDLE only; time-bounded *)
) USINT;
END_TYPE

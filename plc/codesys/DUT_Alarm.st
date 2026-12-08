(* =====================================================================
   AutoLine 360 - OLF-4 - alarm types
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts/src/alarms.ts (generated matrix: plc/alarm_matrix.csv)
   ===================================================================== *)

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_AlarmCode :
(
    NONE          := 0,
    ALM_001_ESTOP := 1,
    ALM_002_DOOR  := 2,
    ALM_003_SERVO := 3,
    ALM_004_INDEX := 4,
    ALM_005_AIR   := 5,
    ALM_006_NOZZLE := 6,
    ALM_007_CAPPER := 7,
    ALM_008_REJECT := 8,
    ALM_009_OUTFEED := 9,
    ALM_010_CONSEC := 10,
    ALM_011_WCLIMIT := 11,
    ALM_012_TANK_LOW := 12,
    ALM_013_TANK_LL := 13,
    ALM_014_STARVED := 14,
    ALM_015_OUTFULL := 15,
    ALM_016_CAPS  := 16,
    ALM_017_LOADCELL := 17,
    ALM_018_DOWN  := 18,
    ALM_019_VISION := 19,
    ALM_020_SETTING := 20,
    ALM_021_PUMP  := 21,
    ALM_022_STARTCHK := 22
) USINT;
END_TYPE

(* Severity rank: lower is more severe. *)
{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_AlarmSeverity :
(
    CRITICAL := 0,
    HIGH     := 1,
    MEDIUM   := 2,
    WARNING  := 3
) USINT;
END_TYPE

(* What the machine does when the alarm is raised. *)
{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_AlarmAction :
(
    NONE    := 0,
    SUSPEND := 1,
    HOLD    := 2,
    ABORT   := 3
) USINT;
END_TYPE

TYPE ST_AlarmDef :
STRUCT
    eSeverity  : E_AlarmSeverity;
    eAction    : E_AlarmAction;
    xLatching  : BOOL;     (* stays listed until acknowledged and reset/cleared/unheld *)
    xLevel     : BOOL;     (* TRUE: level condition each scan; FALSE: event raised by logic *)
END_STRUCT
END_TYPE

TYPE ST_AlarmInstance :
STRUCT
    xPresent       : BOOL;   (* listed *)
    xActive        : BOOL;   (* condition true now *)
    xAcked         : BOOL;
    udiRaisedMs    : UDINT;
    udiOccurrences : UDINT;
END_STRUCT
END_TYPE

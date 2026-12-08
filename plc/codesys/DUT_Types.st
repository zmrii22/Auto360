(* =====================================================================
   AutoLine 360 - OLF-4 - data types
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts/src/snapshot.ts, commands.ts, config.ts

   One file, several TYPE objects. Split them on import if the IDE needs
   one object per file.
   ===================================================================== *)

(* PackML state numbers as in ISA-TR88.00.02. SUSPENDING (13) and
   UNSUSPENDING (14) are not used by this machine. *)
{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_PackMLState :
(
    CLEARING   := 1,
    STOPPED    := 2,
    STARTING   := 3,
    IDLE       := 4,
    SUSPENDED  := 5,
    EXECUTE    := 6,
    STOPPING   := 7,
    ABORTING   := 8,
    ABORTED    := 9,
    HOLDING    := 10,
    HELD       := 11,
    UNHOLDING  := 12,
    RESETTING  := 15,
    COMPLETING := 16,
    COMPLETE   := 17
) USINT;
END_TYPE

(* PackML unit modes: 1 = Production, 2 = Maintenance. *)
{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_MachineMode :
(
    PRODUCTION  := 1,
    MAINTENANCE := 2
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_CycleStep :
(
    WAIT   := 0,
    INDEX  := 1,
    SETTLE := 2,
    WORK   := 3
) USINT;
END_TYPE

(* Common phase enum for the fill, cap and reject stations. *)
{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_StationPhase :
(
    IDLE    := 0,
    DOWN    := 1,  (* fill: DIVE, cap: DOWN, reject: PUSH *)
    ACT     := 2,  (* fill: DOSE, cap: SPIN, reject: CONFIRM *)
    UP      := 3,
    DONE    := 4
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_RejectReason :
(
    NONE       := 0,
    TARE       := 1,
    UNDERFILL  := 2,
    OVERFILL   := 3,
    CAP_TORQUE := 4,
    CAP_VISION := 5
) USINT;
END_TYPE

{attribute 'qualified_only'}
{attribute 'strict'}
TYPE E_JogKind :
(
    NONE   := 0,
    INDEX  := 1,
    NOZZLE := 2,
    CAPPER := 3,
    REJECT := 4
) USINT;
END_TYPE

(* One shift-register cell: what the controller believes about one bottle. *)
TYPE ST_BottleRecord :
STRUCT
    xOccupied   : BOOL;
    udiId       : UDINT;
    usiHead     : USINT;            (* 1..4, fixed for the bottle's life *)
    xTareValid  : BOOL;
    rTareG      : REAL;
    xFilled     : BOOL;
    rDoseMl     : REAL;
    udiCorrGen  : UDINT;            (* nozzle correction generation at fill time *)
    xNetValid   : BOOL;
    rGrossG     : REAL;
    rNetG       : REAL;
    rTorqueNcm  : REAL;
    xVisionDone : BOOL;
    xVisionOk   : BOOL;
    eReject     : E_RejectReason := E_RejectReason.NONE;
END_STRUCT
END_TYPE

(* Per-nozzle weight-control state. *)
TYPE ST_Nozzle :
STRUCT
    rCorrection          : REAL := 1.0;
    udiGeneration        : UDINT;
    uiConsecutiveRejects : UINT;
    rLastNetG            : REAL;
    (* Welford running statistics *)
    udiN                 : UDINT;
    lrMean               : LREAL;
    lrM2                 : LREAL;
    (* fine-correction sample buffer *)
    arBuf                : ARRAY[1..3] OF REAL;
    usiBufN              : USINT;
END_STRUCT
END_TYPE

(* Approved recipe master data, loaded with the batch by the SCADA/MES layer. *)
TYPE ST_Recipe :
STRUCT
    sId           : STRING(8);
    rFillMl       : REAL;
    rDensity      : REAL;      (* g/mL *)
    rTolerancePct : REAL;
    rTareMinG     : REAL;
    rTareMaxG     : REAL;
    rCapMassG     : REAL;
    rTorqueMin    : REAL;      (* N.cm *)
    rTorqueMax    : REAL;
    uiIdealBpm    : UINT;
END_STRUCT
END_TYPE

(* A bottle that has left the register and must be confirmed by a sensor. *)
TYPE ST_Pending :
STRUCT
    xUsed    : BOOL;
    udiId    : UDINT;
    usiHead  : USINT;
    eReason  : E_RejectReason;
    diLeftMs : DINT;           (* time left in the confirm window; frozen at abort *)
    xFrozen  : BOOL;
END_STRUCT
END_TYPE

TYPE ST_Counters :
STRUCT
    udiLoaded       : UDINT;
    udiGood         : UDINT;
    udiRejected     : UDINT;
    audiByReason    : ARRAY[1..5] OF UDINT;   (* indexed by E_RejectReason 1..5 *)
    udiCleared      : UDINT;
    udiCycles       : UDINT;
    udiSkippedDoses : UDINT;
END_STRUCT
END_TYPE
